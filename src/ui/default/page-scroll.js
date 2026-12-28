/** @module page-scroll Move one viewport toward older messages */

import { getMessagesInnerContainer, isThreadReversed, rowMarkerSignature, rowsNearScreen, rowsOnScreen } from "./dom-lookup.js"
import { waitFor } from "./pace.js"
import { isDenied, pressAllowlisted } from "./safe-press.js"
import { isCentredLine, isNotice } from "./thread-notice.js"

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
 * Put a collapsed row back.
 *
 * @param {Element} row
 */
function restoreRow(row) {
	row.style.removeProperty("display")
	const previous = row.getAttribute("data-idmu-unavailable-display")
	if (previous) {
		row.style.display = previous
	}
	row.removeAttribute("data-idmu-collapsed-unavailable")
	row.removeAttribute("data-idmu-unavailable-display")
}

/**
 * Row that keeps its place while others collapse: the oldest one on screen that stays, else the nearest newer one.
 * What lies past it has not been looked at yet, so it must not slide away.
 *
 * @param {Element} root
 * @param {Window} window
 * @param {Element[]} near Newest first
 * @param {Set<Element>} leaving
 * @returns {Element|undefined}
 */
function rowToHold(root, window, near, leaving) {
	const oldest = rowsOnScreen(root, window).at(-1)
	const seen = oldest ? near.slice(0, near.indexOf(oldest) + 1) : near
	return seen.reverse().find(row => !leaving.has(row))
}

/**
 * Take deleted shares and Instagram's own notices (calls, screenshots) out of layout for the rest of the run,
 * so scrolling can pass them. Their text stays in the page.
 *
 * @param {Element} root
 * @param {boolean} [stuck=false] The chat refuses to scroll on, so take out every centred line that is not a date
 * @returns {number}
 */
export function collapseUnavailableCards(root, stuck = false) {
	const view = root.ownerDocument.defaultView
	for (const row of root.querySelectorAll("[data-idmu-collapsed-unavailable]")) {
		// Instagram can put a message in a row that held a notice.
		if (row.getAttribute("data-idmu-collapsed-unavailable") !== rowMarkerSignature(row)) {
			restoreRow(row)
		}
	}
	const near = rowsNearScreen(root, view)
	const cards = near.filter(row => !row.hasAttribute("data-idmu-collapsed-unavailable")
		&& (isUnavailableShare(row) || isNotice(row) || (stuck && isCentredLine(row))))
	if (cards.length === 0) {
		return 0
	}
	const held = rowToHold(root, view, near, new Set(cards))
	const before = held?.getBoundingClientRect().top
	for (const row of cards) {
		row.setAttribute("data-idmu-collapsed-unavailable", rowMarkerSignature(row))
		row.setAttribute("data-idmu-unavailable-display", row.style.display || "")
		row.style.setProperty("display", "none", "important")
	}
	const moved = held ? held.getBoundingClientRect().top - before : 0
	if (Math.abs(moved) > 1) {
		root.scrollTop += moved
	}
	return cards.length
}

/**
 * @param {Window} window
 */
export function restoreCollapsedUnavailable(window) {
	window.document.querySelectorAll("[data-idmu-collapsed-unavailable]").forEach(restoreRow)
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
 * @param {number} [share=1] Part of the usual step to take
 * @returns {boolean}
 */
export function scrollOnePageOlder(root, window, share = 1) {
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
	const next = current + towardOlder * Math.max(24, Math.round(step * share))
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

// A second full step gives an animation time to end. A short one can slip in under whatever pushes back.
const STEP_SHARES = [1, 1, 0.25]

/**
 * One step toward older messages after the current viewport has been handled.
 * Only at the older edge is the next page of history asked for.
 *
 * Instagram can throw the view back when some rows come into sight. That is not the end of the chat, and
 * jumping to the older edge from there would pass over messages nobody has looked at.
 *
 * @param {Element} root
 * @param {Window} window
 * @param {AbortSignal} [signal]
 * @param {{ isPaused: () => boolean, gate: (signal?: AbortSignal) => Promise<void> }} [hold]
 * @returns {Promise<"scrolled"|"fetched"|"done"|"stalled"|"pushed"|"aborted">} Pushed: older messages are there, but the chat keeps jumping back
 */
export async function loadNextPage(root, window, signal, hold) {
	if (signal?.aborted) {
		return "aborted"
	}
	if (collapseUnavailableCards(root) > 0) {
		// Rows moved up into the space. Look at them before going on.
		return "scrolled"
	}
	const start = Number.isFinite(root.scrollTop) ? root.scrollTop : 0
	const height = root.scrollHeight
	let pushed = false
	for (const share of STEP_SHARES) {
		const beforeTop = Number.isFinite(root.scrollTop) ? root.scrollTop : 0
		const before = mountedState(root)
		const room = Math.abs(beforeTop - scrollMetrics(root, window).top)
		// Thrown back within the same step looks like no step at all, but there is still a long way to go.
		if (!scrollOnePageOlder(root, window, share) && room <= Math.max(EDGE_GAP, root.clientHeight * 0.9)) {
			break
		}
		await waitFor(160, signal, hold)
		if (signal?.aborted) {
			return "aborted"
		}
		if (scrollHeldOlder(root, window, beforeTop) || gainedRows(root, before)) {
			return "scrolled"
		}
		pushed = true
		if (collapseUnavailableCards(root, true) > 0) {
			return "scrolled"
		}
	}
	const page = await fetchOlderPage(root, window, signal, hold)
	if (!pushed || page === "aborted") {
		return page
	}
	// More history can move whatever pushes back, but carry on from here, not from the older edge.
	root.scrollTop = scrollMetrics(root, window).reversed ? start : start + root.scrollHeight - height
	return page === "done" ? "pushed" : page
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
 * @returns {Promise<"fetched"|"scrolled"|"done"|"stalled"|"aborted">}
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
		// Pushed off the edge, so Instagram never sees it and never fetches.
		const { top } = scrollMetrics(root, window)
		if (Math.abs(root.scrollTop - top) > EDGE_GAP && collapseUnavailableCards(root, true) > 0) {
			return "scrolled"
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
