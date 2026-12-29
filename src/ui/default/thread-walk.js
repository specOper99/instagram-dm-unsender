/** @module thread-walk One pass over the thread, from the page on screen to the oldest message */

import { collapseUnavailableCards, holdScrollAnchor, loadNextPage, scrollMetrics, settleAtNewest } from "./page-scroll.js"
import { waitFor } from "./pace.js"

const MAX_STEPS = 50000
const MAX_LOOKUPS_PER_SCREEN = 5

/**
 * The open thread's scroller. React can replace it in the middle of a run.
 *
 * @param {import("../../idmu/idmu.js").default} idmu
 * @returns {Element|null}
 */
export function threadRoot(idmu) {
	const root = idmu.uipi?.ui?.identifier?.uiMessagesWrapper?.root
	return root || null
}

/**
 * @param {import("../../idmu/idmu.js").default} idmu
 * @param {AbortSignal} signal
 * @param {{ gate: function(AbortSignal): Promise<void>, isPaused: function(): boolean }} hold
 * @returns {Promise<Element|null>}
 */
async function reconnect(idmu, signal, hold) {
	for (let attempt = 0; attempt < 20 && !signal.aborted; attempt++) {
		try {
			idmu.loadUIPI()
			return threadRoot(idmu)
		} catch (error) {
			console.debug(error)
		}
		await waitFor(250, signal, hold)
	}
	return null
}

/**
 * Some rows cannot be judged until the date separator above them loads. Load up to it, then come back,
 * because by then the rows are off screen and the walk only goes one way.
 *
 * @param {Element} root
 * @param {Window} view
 * @param {AbortSignal} signal
 * @param {{ gate: function(AbortSignal): Promise<void>, isPaused: function(): boolean }} hold
 * @param {function(): Element[]} waiting
 * @returns {Promise<"scrolled"|"fetched"|"done"|"stalled"|"pushed"|"aborted">}
 */
async function loadDates(root, view, signal, hold, waiting) {
	const { reversed } = scrollMetrics(root, view)
	const fromNewest = reversed ? root.scrollTop : root.scrollHeight - root.scrollTop
	const bottom = (row) => row.getBoundingClientRect().bottom
	const target = waiting().filter(row => row.getBoundingClientRect().height > 0).sort((a, b) => bottom(b) - bottom(a))[0]
	let page = "scrolled"
	while ((page === "scrolled" || page === "fetched") && waiting().length > 0) {
		page = await loadNextPage(root, view, signal, hold)
	}
	// Twice, because rows that were never drawn only get their real height once they are near.
	for (let pass = 0; pass < 2 && page !== "aborted" && root.isConnected; pass++) {
		if (target?.isConnected) {
			root.scrollTop += bottom(target) - root.getBoundingClientRect().bottom + 8
		} else {
			root.scrollTop = reversed ? fromNewest : root.scrollHeight - fromNewest
		}
		root.dispatchEvent(new view.Event("scroll", { bubbles: true }))
		await waitFor(100, signal, hold)
	}
	return signal.aborted ? "aborted" : page
}

/**
 * Handle what is on screen, then move one page older, until there is nothing older.
 *
 * @param {object} options
 * @param {import("../../idmu/idmu.js").default} options.idmu
 * @param {AbortSignal} options.signal Captured when the run starts. A later run must not replace it.
 * @param {{ gate: function(AbortSignal): Promise<void>, isPaused: function(): boolean }} options.hold
 * @param {function(boolean): Promise<boolean|void>} options.visit Handles the rows on screen. True when it changed any. The flag says no older page is left.
 * @param {function("scrolled"|"fetched"): void} [options.onPage]
 * @param {function(): string} [options.stopReason] Why to end before the oldest message: "refused", "limit", or "range". Empty to go on
 * @param {function(): Element[]} [options.waiting] Rows the last visit passed over because their date is not loaded
 * @param {boolean} [options.fromNewest] Start at the newest message, wherever the thread is scrolled
 * @returns {Promise<"done"|"stalled"|"missing"|"aborted"|"refused"|"limit"|"range"|"pushed"|"unanchored">}
 */
export async function walkThread({ idmu, signal, hold, visit, onPage, stopReason = () => "", waiting = () => [], fromNewest = false }) {
	const view = idmu.window
	let root = threadRoot(idmu)
	if (!root) {
		return "missing"
	}
	const wasMounted = root.isConnected
	let release = holdScrollAnchor(root)
	try {
		if (fromNewest && !await settleAtNewest(root, view, signal, hold)) {
			return signal.aborted ? "aborted" : "unanchored"
		}
		collapseUnavailableCards(root)
		let isLastPage = false
		let lookups = 0
		for (let step = 0; step < MAX_STEPS; step++) {
			await hold.gate(signal)
			if (signal.aborted) {
				return "aborted"
			}
			if (wasMounted && !root.isConnected) {
				release()
				root = await reconnect(idmu, signal, hold)
				if (!root) {
					release = () => {}
					return signal.aborted ? "aborted" : "missing"
				}
				release = holdScrollAnchor(root)
			}
			await visit(isLastPage)
			if (signal.aborted) {
				return "aborted"
			}
			const early = stopReason()
			if (early) {
				return early
			}
			if (!isLastPage && lookups < MAX_LOOKUPS_PER_SCREEN && waiting().length > 0) {
				lookups++
				const reached = await loadDates(root, view, signal, hold, waiting)
				if (reached === "aborted" || reached === "stalled" || reached === "pushed") {
					return reached
				}
				isLastPage = reached === "done"
				continue
			}
			lookups = 0
			const page = await loadNextPage(root, view, signal, hold)
			if (page === "scrolled" || page === "fetched") {
				onPage?.(page)
				continue
			}
			if (page === "aborted") {
				return "aborted"
			}
			// Removing rows can bring others into view, so finish only when a last look changes nothing.
			if (await visit(page === "done") && !signal.aborted && !stopReason()) {
				continue
			}
			if (signal.aborted) {
				return "aborted"
			}
			return stopReason() || page
		}
		return "stalled"
	} finally {
		release()
	}
}

/**
 * @param {string} outcome
 * @returns {string}
 */
export function outcomeLine(outcome) {
	return {
		aborted: "Aborted.",
		pushed: "Stopped. Instagram keeps moving the chat back, so older messages were not reached.",
		stalled: "Stopped. Older messages did not load.",
		missing: "Stopped. No message list on screen.",
		refused: "Stopped. Instagram keeps refusing. Wait a while before starting again.",
		limit: "Done. Reached your limit.",
		range: "Done. Reached the start of your dates.",
		unanchored: "Stopped. Couldn't get back to the newest message, so none were touched.",
	}[outcome] || "Done."
}
