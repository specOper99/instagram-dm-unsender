/** @module page-scroll Move one viewport toward older messages */

import { getMessagesInnerContainer, isThreadReversed, rowsNearScreen } from "./dom-lookup.js"
import { waitFor } from "./pace.js"
import { isDenied, pressAllowlisted } from "./safe-press.js"

const SCROLL_BOTTOM_LABEL = /scroll to (the )?(bottom|latest|newest|most recent)|go to (the )?(latest|newest|bottom)|most recent message|new messages/i
const EDGE_GAP = 48

/**
 * @param {Element} root
 * @param {Window} window
 * @returns {{ reversed: boolean, top: number, newest: number }}
 */
export function scrollMetrics(root, window) {
	const reversed = isThreadReversed(root, window)
	const span = Math.max(0, root.scrollHeight - root.clientHeight)
	return {
		reversed,
		top: reversed ? -span : 0,
		newest: reversed ? 0 : span,
	}
}

/**
 * Newest edge. Does not pull older history.
 *
 * @param {Element} root
 * @param {Window} window
 */
export function scrollToNewest(root, window) {
	const { newest } = scrollMetrics(root, window)
	root.scrollTop = newest
	root.dispatchEvent(new window.Event("scroll"))
}

/**
 * Push the scroller toward the newest edge. column-reverse often ignores a bare scrollTop write.
 *
 * @param {Element} root
 * @param {Window} window
 */
export function pokeNewest(root, window) {
	const { newest } = scrollMetrics(root, window)
	const before = Number.isFinite(root.scrollTop) ? root.scrollTop : 0
	root.scrollTop = newest
	const page = Math.max(120, root.clientHeight || 0)
	if (typeof root.scrollBy === "function") {
		try {
			root.scrollBy(0, newest >= before ? page : -page)
		} catch (error) {
			console.debug(error)
		}
	}
	root.scrollTop = newest
	root.dispatchEvent(new window.Event("scroll", { bubbles: true }))
	if (typeof window.WheelEvent === "function") {
		root.dispatchEvent(new window.WheelEvent("wheel", {
			deltaY: newest >= before ? page : -page,
			bubbles: true,
			cancelable: true,
		}))
	}
}

/**
 * Instagram shows a jump-to-latest control once the thread is scrolled up.
 * Only buttons inside the thread scroller qualify.
 *
 * @param {Element} root
 * @returns {boolean}
 */
export function clickScrollToNewest(root) {
	if (!root) {
		return false
	}
	const buttons = root.querySelectorAll("button, [role='button']")
	for (const button of buttons) {
		const label = `${button.getAttribute("aria-label") || ""} ${button.getAttribute("title") || ""}`.replace(/\s+/g, " ").trim()
		if (!SCROLL_BOTTOM_LABEL.test(label) || isDenied(label)) {
			continue
		}
		if (pressAllowlisted(button, () => SCROLL_BOTTOM_LABEL.test(label))) {
			return true
		}
	}
	return false
}

/**
 * Stop after two loads that change neither the mounted rows nor scrollTop.
 * A real end of history (`noMore`) stops on the first unchanged load.
 *
 * @returns {{ note: function({ stampChanged?: boolean, scrollMoved?: boolean, noMore?: boolean }): "continue"|"done"|"stalled" }}
 */
export function createHistoryCursor() {
	let stuck = 0
	return {
		note({ stampChanged = false, scrollMoved = false, noMore = false } = {}) {
			if (stampChanged || scrollMoved) {
				stuck = 0
				return "continue"
			}
			stuck += 1
			if (noMore) {
				return "done"
			}
			if (stuck >= 2) {
				return "stalled"
			}
			return "continue"
		},
	}
}

/**
 * Go to the newest message and check that the list stayed there.
 *
 * @param {Element} root
 * @param {Window} window
 * @param {AbortSignal} [signal]
 * @param {{ isPaused: () => boolean, gate: (signal?: AbortSignal) => Promise<void> }} [hold]
 * @returns {Promise<boolean>}
 */
export async function settleAtNewest(root, window, signal, hold) {
	let settled = 0
	for (let attempt = 0; attempt < 40 && !signal?.aborted; attempt++) {
		const { newest } = scrollMetrics(root, window)
		if (Math.abs(root.scrollTop - newest) <= 5) {
			settled++
			if (settled >= 3) {
				return true
			}
		} else {
			settled = 0
			scrollToNewest(root, window)
		}
		await waitFor(100, signal, hold)
	}
	return false
}

/**
 * A deleted share inside the thread, not the end of the chat.
 * "Message unavailable / This content may have been deleted by its owner..."
 * Instagram jumps the viewport while that card is in layout.
 *
 * @param {Element} row
 * @returns {boolean}
 */
export function isUnavailableShare(row) {
	const text = (row?.textContent || "").replace(/\s+/g, " ").trim()
	if (text.length < 16 || text.length > 700) {
		return false
	}
	const title = /message unavailable|message not available|this message is unavailable/i.test(text)
	if (!title) {
		return false
	}
	if (/deleted by its owner|hidden by their privacy settings|privacy settings/i.test(text)) {
		return true
	}
	return text.length < 80
}

/**
 * Take those cards out of layout for the rest of the run so scrolling can pass them.
 *
 * @param {Element} root
 * @returns {number}
 */
export function collapseUnavailableCards(root) {
	let collapsed = 0
	const cards = rowsNearScreen(root, root.ownerDocument.defaultView)
		.filter(row => !row.hasAttribute("data-idmu-collapsed-unavailable") && isUnavailableShare(row))
	for (const row of cards) {
		row.setAttribute("data-idmu-collapsed-unavailable", "")
		row.setAttribute("data-idmu-unavailable-display", row.style.display || "")
		row.style.setProperty("display", "none", "important")
		collapsed++
	}
	return collapsed
}

/**
 * @param {Window} window
 */
export function restoreCollapsedUnavailable(window) {
	for (const row of window.document.querySelectorAll("[data-idmu-collapsed-unavailable]")) {
		row.style.removeProperty("display")
		const previous = row.getAttribute("data-idmu-unavailable-display")
		if (previous) {
			row.style.display = previous
		}
		row.removeAttribute("data-idmu-collapsed-unavailable")
		row.removeAttribute("data-idmu-unavailable-display")
	}
}

/**
 * True when scrollTop is closer to the older edge than it was.
 * A snap back toward the newest messages is not progress.
 *
 * @param {Element} root
 * @param {Window} window
 * @param {number} beforeTop
 * @returns {boolean}
 */
export function scrollHeldOlder(root, window, beforeTop) {
	const { top } = scrollMetrics(root, window)
	const now = Number.isFinite(root.scrollTop) ? root.scrollTop : beforeTop
	const start = Number.isFinite(beforeTop) ? beforeTop : now
	return Math.abs(start - top) - Math.abs(now - top) > 5
}

/**
 * Move one viewport older, then see whether Instagram kept that position.
 * "snapped" means Instagram threw the viewport back. Do not wheel again on that pass.
 *
 * @param {Element} root
 * @param {Window} window
 * @param {AbortSignal} [signal]
 * @param {{ isPaused: () => boolean, gate: (signal?: AbortSignal) => Promise<void> }} [hold]
 * @returns {Promise<"scrolled"|"edge"|"snapped"|"aborted">}
 */
export async function advanceOlder(root, window, signal, hold) {
	if (signal?.aborted) {
		return "aborted"
	}
	collapseUnavailableCards(root)
	const beforeTop = Number.isFinite(root.scrollTop) ? root.scrollTop : 0
	if (!scrollOnePageOlder(root, window)) {
		return "edge"
	}
	await waitFor(160, signal, hold)
	if (signal?.aborted) {
		return "aborted"
	}
	collapseUnavailableCards(root)
	if (!scrollHeldOlder(root, window, beforeTop)) {
		return "snapped"
	}
	return "scrolled"
}

/**
 * One viewport toward older messages. False when that edge is already in view.
 *
 * @param {Element} root
 * @param {Window} window
 * @returns {boolean}
 */
export function scrollOnePageOlder(root, window) {
	const { top } = scrollMetrics(root, window)
	const current = Number.isFinite(root.scrollTop) ? root.scrollTop : 0
	const room = Math.abs(current - top)
	if (room <= EDGE_GAP) {
		return false
	}
	const page = Math.max(120, root.clientHeight || 0)
	// A virtual list reports only the mounted span. A big step lands on the loader and Instagram fetches the rest.
	const virtual = room < page * 0.9
	const gap = virtual ? Math.max(EDGE_GAP, Math.round(room * 0.45)) : EDGE_GAP
	if (room <= gap) {
		return false
	}
	const step = virtual
		? Math.min(120, Math.round(room - gap))
		: Math.min(Math.round(page * 0.8), Math.round(room - gap))
	if (step < 24) {
		return false
	}
	const towardOlder = current > top ? -1 : 1
	const next = current + towardOlder * step
	if (Math.abs(next - top) < 2 || Math.abs(next - current) <= 2) {
		return false
	}
	root.scrollTop = next
	root.dispatchEvent(new window.Event("scroll", { bubbles: true }))
	const after = Number.isFinite(root.scrollTop) ? root.scrollTop : current
	return Math.abs(after - current) > 2
}

/**
 * Ask for one older page without parking on the loader.
 * Parking there is what makes Instagram fetch the rest of the thread before the next unsend.
 *
 * @param {Element} root
 * @param {Window} window
 * @param {AbortSignal} [signal]
 * @param {{ isPaused: () => boolean, gate: (signal?: AbortSignal) => Promise<void> }} [hold]
 * @returns {Promise<{ aborted: boolean, grew: boolean }>}
 */
export async function releaseOlder(root, window, signal, hold) {
	if (signal?.aborted) {
		return { aborted: true, grew: false }
	}
	const before = contentStamp(root)
	const beforeHeight = root.scrollHeight
	const startTop = Number.isFinite(root.scrollTop) ? root.scrollTop : 0
	scrollOnePageOlder(root, window)
	await waitFor(80, signal, hold)
	if (hasThreadLoader(root)) {
		easeTowardNewest(root, window, 80)
	}
	const grew = contentStamp(root) !== before || root.scrollHeight > beforeHeight + 20
		|| scrollHeldOlder(root, window, startTop)
	return { aborted: false, grew }
}

/**
 * What is mounted right now. Reading the text of a long thread on every step is what this avoids.
 *
 * @param {Element} root
 * @returns {{ height: number, count: number, first: Element|null, last: Element|null }}
 */
function mountedState(root) {
	const inner = getMessagesInnerContainer(root)
	return { height: root.scrollHeight, count: inner.childElementCount, first: inner.firstElementChild, last: inner.lastElementChild }
}

/**
 * @param {Element} root
 * @param {{ height: number, count: number, first: Element|null, last: Element|null }} before
 * @returns {boolean}
 */
function gainedRows(root, before) {
	const now = mountedState(root)
	return now.count > before.count || now.height > before.height + 20 || now.first !== before.first || now.last !== before.last
}

/**
 * One step toward older messages after the current viewport has been handled.
 * Only at the older edge is the next page of history asked for.
 *
 * @param {Element} root
 * @param {Window} window
 * @param {AbortSignal} [signal]
 * @param {{ isPaused: () => boolean, gate: (signal?: AbortSignal) => Promise<void> }} [hold]
 * @returns {Promise<"scrolled"|"fetched"|"done"|"stalled"|"aborted">}
 */
export async function loadNextPage(root, window, signal, hold) {
	if (signal?.aborted) {
		return "aborted"
	}
	collapseUnavailableCards(root)
	const beforeTop = Number.isFinite(root.scrollTop) ? root.scrollTop : 0
	const before = mountedState(root)
	if (scrollOnePageOlder(root, window)) {
		await waitFor(160, signal, hold)
		if (signal?.aborted) {
			return "aborted"
		}
		if (scrollHeldOlder(root, window, beforeTop) || gainedRows(root, before)) {
			return "scrolled"
		}
	}
	return fetchOlderPage(root, window, signal, hold)
}

const FETCH_POLL_MS = 100
const FETCH_QUIET_MS = 2500
const FETCH_LOADING_MS = 20000

/**
 * Touch the older edge and wait for one page. A slow connection shows a loader for seconds,
 * and leaving then reports a finished chat with most of it still there.
 * Once the page arrives the edge is out of view again, so Instagram does not fetch the rest.
 *
 * @param {Element} root
 * @param {Window} window
 * @param {AbortSignal} [signal]
 * @param {{ isPaused: () => boolean, gate: (signal?: AbortSignal) => Promise<void> }} [hold]
 * @returns {Promise<"fetched"|"done"|"stalled"|"aborted">}
 */
async function fetchOlderPage(root, window, signal, hold) {
	const before = mountedState(root)
	let waited = 0
	for (; waited < (hasThreadLoader(root) ? FETCH_LOADING_MS : FETCH_QUIET_MS); waited += FETCH_POLL_MS) {
		// Instagram listens for the edge coming into view, so step off it and back now and then.
		if (waited % 1000 === 0) {
			if (waited > 0) {
				easeTowardNewest(root, window, 80)
			}
			const { top } = scrollMetrics(root, window)
			wheelOneScreen(root, window)
			root.scrollTop = top
			root.dispatchEvent(new window.Event("scroll", { bubbles: true }))
		}
		await waitFor(FETCH_POLL_MS, signal, hold)
		if (signal?.aborted) {
			return "aborted"
		}
		if (gainedRows(root, before)) {
			await waitFor(FETCH_POLL_MS, signal, hold)
			const added = root.scrollHeight - before.height
			if (added > 0 && root.scrollTop >= 0 && root.scrollTop <= 5 && !scrollMetrics(root, window).reversed) {
				root.scrollTop = added
			}
			return signal?.aborted ? "aborted" : "fetched"
		}
	}
	return hasThreadLoader(root) ? "stalled" : "done"
}

/**
 * Keep the browser from sliding the thread when rows collapse.
 *
 * @param {Element} root
 * @returns {() => void}
 */
export function holdScrollAnchor(root) {
	if (!root) {
		return () => {}
	}
	const previous = root.style.overflowAnchor
	root.style.setProperty("overflow-anchor", "none")
	return () => {
		if (previous) {
			root.style.overflowAnchor = previous
		} else {
			root.style.removeProperty("overflow-anchor")
		}
	}
}

/**
 * One flick toward older rows when a scrollTop write does not stick.
 *
 * @param {Element} root
 * @param {Window} window
 */
function wheelOneScreen(root, window) {
	if (typeof window.WheelEvent !== "function") {
		return
	}
	const { top } = scrollMetrics(root, window)
	const current = Number.isFinite(root.scrollTop) ? root.scrollTop : 0
	const page = Math.max(120, root.clientHeight || 0)
	const dir = current > top ? -1 : 1
	root.dispatchEvent(new window.WheelEvent("wheel", {
		deltaY: dir * Math.round(page * 0.8),
		bubbles: true,
		cancelable: true,
	}))
}

/**
 * @param {Element} root
 * @param {Window} window
 * @param {number} px
 */
function easeTowardNewest(root, window, px) {
	const { newest, top } = scrollMetrics(root, window)
	const current = Number.isFinite(root.scrollTop) ? root.scrollTop : 0
	const dir = newest >= top ? 1 : -1
	const raw = current + dir * px
	const next = dir > 0 ? Math.min(newest, raw) : Math.max(newest, raw)
	if (Math.abs(next - current) <= 2) {
		return
	}
	root.scrollTop = next
	root.dispatchEvent(new window.Event("scroll", { bubbles: true }))
}

/**
 * @param {Element} root
 * @returns {boolean}
 */
function hasThreadLoader(root) {
	for (const bar of root.querySelectorAll("[role=progressbar]")) {
		const rect = bar.getBoundingClientRect()
		if (rect.height > 0 && rect.width > 0) {
			return true
		}
	}
	return false
}

/**
 * Identity of the rows currently mounted. scrollHeight alone stays flat on a virtualized list.
 *
 * @param {Element} root
 * @returns {string}
 */
export function contentStamp(root) {
	const text = (root.textContent || "").replace(/\s+/g, " ").trim()
	return `${root.scrollHeight}|${root.childElementCount}|${text.length}|${text.slice(0, 180)}|${text.slice(-180)}`
}
