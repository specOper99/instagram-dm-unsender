/** @module hide-incoming Optionally collapse the other person's rows during unsend */

import { findMessagesWrapper, getMessagesInnerContainer, isSentByCurrentUser, rowMarkerSignature, rowsNearScreen } from "./dom-lookup.js"
import { isUnavailableShare } from "./page-scroll.js"
import { isStartValue } from "./row-content.js"

const STORAGE_KEY = "idmu-hide-incoming"

/**
 * @param {Window} window
 * @returns {boolean}
 */
export function isHideIncomingEnabled(window) {
	try {
		return window.localStorage.getItem(STORAGE_KEY) === "1"
	} catch (error) {
		console.debug(error)
		return false
	}
}

/**
 * @param {Window} window
 * @param {boolean} enabled
 */
export function setHideIncomingEnabled(window, enabled) {
	try {
		window.localStorage.setItem(STORAGE_KEY, enabled ? "1" : "0")
	} catch (error) {
		console.debug(error)
	}
	syncHideIncoming(window)
}

let hideObserver = null
let hideWatchWindow = null
let hidePaused = false
let hideApplying = false
let hideFrame = 0
let hideFrameKind = ""
let hideStale = true

/**
 * @param {Window} window
 */
export function syncHideIncoming(window) {
	if (!isHideIncomingEnabled(window)) {
		stopHideIncomingWatch()
		showHiddenIncoming(window)
		return
	}
	startHideIncomingWatch(window)
	applyHideIncoming(window)
}

/**
 * Keep their rows collapsed after the run when the switch is still on.
 *
 * @param {Window} window
 */
export function settleHiddenIncoming(window) {
	if (isHideIncomingEnabled(window)) {
		applyHideIncoming(window)
		return
	}
	showHiddenIncoming(window)
}

/**
 * Reaction removal needs the row on screen. Hold the watcher until that click finishes.
 */
export function pauseIncomingHide() {
	hidePaused = true
}

/**
 * @param {Window} window
 */
export function resumeIncomingHide(window) {
	hidePaused = false
	if (hideStale) {
		scheduleHideIncoming(window)
	}
}

/**
 * One layout pass per frame. Instagram mutates the thread constantly.
 *
 * @param {Window} window
 */
function scheduleHideIncoming(window) {
	if (hideFrame || hidePaused || hideApplying || !isHideIncomingEnabled(window)) {
		return
	}
	const run = () => {
		hideFrame = 0
		hideFrameKind = ""
		if (hidePaused || hideApplying || !isHideIncomingEnabled(window)) {
			return
		}
		hideApplying = true
		let hidden = 0
		try {
			hidden = applyHideIncoming(window)
		} finally {
			hideApplying = false
		}
		// Rows that moved up into the freed space are next.
		if (hidden > 0) {
			scheduleHideIncoming(window)
		}
	}
	if (typeof window.requestAnimationFrame === "function") {
		hideFrameKind = "frame"
		hideFrame = window.requestAnimationFrame(run)
		return
	}
	hideFrameKind = "timeout"
	hideFrame = window.setTimeout(run, 16)
}

/**
 * Only a change inside the thread can add a row to hide. The rest of Instagram, and this
 * script's own menu, change several times a second.
 *
 * @param {Window} window
 * @param {MutationRecord[]} mutations
 * @returns {boolean}
 */
function touchesThread(window, mutations) {
	const outside = mutations.filter(({ target }) => !target.parentElement?.closest("#idmu-root") && target.id !== "idmu-root")
	if (outside.length === 0) {
		return false
	}
	const root = findMessagesWrapper(window)
	return Boolean(root) && outside.some(({ target }) => root.contains(target) || target.contains(root))
}

let hideScroll = null

function startHideIncomingWatch(window) {
	if (hideObserver && hideWatchWindow === window) {
		return
	}
	stopHideIncomingWatch()
	hideWatchWindow = window
	const refresh = () => {
		hideStale = true
		scheduleHideIncoming(window)
	}
	hideObserver = new MutationObserver((mutations) => {
		if (touchesThread(window, mutations)) {
			if (!hidePaused) {
				const changed = new Set(mutations.map(({ target }) => (target.closest ? target : target.parentElement)?.closest("[data-idmu-hidden-incoming]")))
				changed.delete(null)
				changed.delete(undefined)
				changed.forEach(checkHiddenRow)
			}
			refresh()
		}
	})
	hideObserver.observe(window.document.body, { childList: true, characterData: true, subtree: true })
	// Rows are hidden as they come near the pane, so scrolling has to look again.
	hideScroll = (event) => {
		if (event.target === findMessagesWrapper(window)) {
			refresh()
		}
	}
	window.document.addEventListener("scroll", hideScroll, { capture: true, passive: true })
}

function stopHideIncomingWatch() {
	if (hideObserver) {
		hideObserver.disconnect()
	}
	hideObserver = null
	if (hideScroll && hideWatchWindow) {
		hideWatchWindow.document.removeEventListener("scroll", hideScroll, { capture: true })
	}
	hideScroll = null
	if (hideFrame && hideWatchWindow) {
		if (hideFrameKind === "frame" && typeof hideWatchWindow.cancelAnimationFrame === "function") {
			hideWatchWindow.cancelAnimationFrame(hideFrame)
		} else {
			hideWatchWindow.clearTimeout(hideFrame)
		}
	}
	hideFrame = 0
	hideFrameKind = ""
	hideWatchWindow = null
}

/**
 * @param {Window} window
 * @returns {number}
 */
export function applyHideIncoming(window) {
	if (!isHideIncomingEnabled(window)) {
		return 0
	}
	const root = findMessagesWrapper(window)
	if (!root) {
		return 0
	}
	hideStale = false
	return hideIncomingMessages(root, window)
}

/**
 * Incoming only when the row itself says so.
 * A row that merely failed the outgoing check stays on screen, so an own message
 * with a missing alignment signal is never removed from the unsend pass.
 *
 * @param {Element} row
 * @param {Window} window
 * @returns {boolean}
 */
export function isConfidentlyIncoming(row, window) {
	if (row.hasAttribute("data-idmu-ignore") || row.hasAttribute("data-idmu-unsent")) {
		return false
	}
	if (isSentByCurrentUser(row, window) || hugsRight(row)) {
		return false
	}
	if (isUnavailableShare(row) || hasProfileMark(row) || hasLeftAvatar(row) || sitsOnTheLeft(row)) {
		return true
	}
	const queue = [{ el: row, depth: 0 }]
	while (queue.length > 0) {
		const { el, depth } = queue.shift()
		const style = window.getComputedStyle(el)
		if (isStartAligned(style) || style.marginRight === "auto") {
			return true
		}
		const label = el.getAttribute("aria-label") || ""
		if (/^open the profile page of/i.test(label)) {
			return true
		}
		if (depth < 8) {
			for (const child of el.children) {
				queue.push({ el: child, depth: depth + 1 })
			}
		}
	}
	return hugsLeft(row)
}

/**
 * Your bubble hugs the right. A shared post of theirs does not, and a reaction badge is not a bubble.
 *
 * @param {Element} row
 * @returns {boolean}
 */
function hugsRight(row) {
	const rect = row.getBoundingClientRect()
	if (rect.width <= 100 || rect.height <= 0) {
		return false
	}
	for (const child of row.querySelectorAll("div, span")) {
		const childRect = child.getBoundingClientRect()
		if (childRect.width < 20 || childRect.height < 16 || childRect.width > rect.width * 0.92) {
			continue
		}
		const atRightEdge = rect.right - childRect.right < 24
		const pastCentre = childRect.left > rect.left + rect.width * 0.45
		if (atRightEdge && pastCentre && !child.closest("button, [role=button]") && !child.querySelector("button, [role=button]")) {
			return true
		}
	}
	return false
}

/**
 * @param {Element} row
 * @returns {boolean}
 */
function hasProfileMark(row) {
	for (const img of row.querySelectorAll("img")) {
		const alt = `${img.getAttribute("alt") || ""} ${img.getAttribute("aria-label") || ""}`
		if (/profile picture|profile photo|صورة الملف|صورة شخصية/i.test(alt)) {
			return true
		}
	}
	for (const el of row.querySelectorAll("[aria-label]")) {
		const label = el.getAttribute("aria-label") || ""
		if (label.length > 80) {
			continue
		}
		if (/^open the profile page of/i.test(label) || /profile picture|profile photo/i.test(label)) {
			return true
		}
	}
	return false
}

/**
 * Avatar sits in the top-left gutter. The share preview is a large image and does not count.
 *
 * @param {Element} row
 * @returns {boolean}
 */
function hasLeftAvatar(row) {
	const rect = row.getBoundingClientRect()
	if (rect.width < 120 || rect.height < 24) {
		return false
	}
	for (const img of row.querySelectorAll("img")) {
		const box = img.getBoundingClientRect()
		if (box.width < 20 || box.width > 56 || box.height < 20 || box.height > 56) {
			continue
		}
		const left = box.left - rect.left
		if (left >= -2 && left < 88 && box.top - rect.top < 88) {
			return true
		}
	}
	return false
}

/**
 * Their share card leaves a wide gap on the right. Yours is glued to the right edge.
 *
 * @param {Element} row
 * @returns {boolean}
 */
function sitsOnTheLeft(row) {
	const rect = row.getBoundingClientRect()
	if (rect.width <= 140 || rect.height <= 0) {
		return false
	}
	for (const child of row.querySelectorAll("div")) {
		const box = child.getBoundingClientRect()
		if (box.width < 40 || box.height < 20 || box.width > rect.width * 0.98) {
			continue
		}
		const leftGutter = box.left - rect.left
		const rightGutter = rect.right - box.right
		if (leftGutter < 110 && rightGutter > 36 && leftGutter + 8 < rightGutter) {
			return true
		}
	}
	return false
}

/**
 * @param {CSSStyleDeclaration} style
 * @returns {boolean}
 */
function isStartAligned(style) {
	return [style.justifyContent, style.alignItems, style.alignSelf, style.justifySelf]
		.some(isStartValue)
}

/**
 * Incoming bubbles sit on the left. The avatar gutter is wider than the bubble's own padding.
 *
 * @param {Element} row
 * @returns {boolean}
 */
function hugsLeft(row) {
	const rect = row.getBoundingClientRect()
	if (rect.width <= 100 || rect.height <= 0) {
		return false
	}
	for (const child of row.querySelectorAll("div, span")) {
		const childRect = child.getBoundingClientRect()
		if (childRect.width < 20 || childRect.height < 16 || childRect.width > rect.width * 0.92) {
			continue
		}
		const center = childRect.left + childRect.width / 2
		const leftGutter = childRect.left - rect.left
		if (leftGutter < 96 && center < rect.left + rect.width * 0.5) {
			return true
		}
	}
	return false
}

/**
 * @param {Element} root
 * @returns {Element}
 */
function messageList(root) {
	const dense = getMessagesInnerContainer(root)
	// With a layout the width already told the list from a card. Without one, a small thread can lose to a card inside it.
	if (root.getBoundingClientRect().width > 0 || dense.querySelector("[role=row]")) {
		return dense
	}
	let cursor = dense
	while (cursor && cursor.parentElement && root.contains(cursor.parentElement)) {
		const parent = cursor.parentElement
		const siblings = [...parent.children].filter(child => child !== cursor && child.childElementCount > 0)
		if (parent.childElementCount >= 2 && siblings.length > 0) {
			return parent
		}
		if (parent === root) {
			break
		}
		cursor = parent
	}
	return dense
}

/**
 * @param {Element} row
 */
function unmarkHidden(row) {
	row.removeAttribute("data-idmu-hidden-incoming")
	row.removeAttribute("data-idmu-prev-display")
	row.removeAttribute("data-idmu-hide-sig")
}

/**
 * Instagram can put another message in a hidden row, or write its own style back.
 *
 * @param {Element} row
 */
function checkHiddenRow(row) {
	if (!row.hasAttribute("data-idmu-hidden-incoming")) {
		return
	}
	if (row.getAttribute("data-idmu-hide-sig") !== rowMarkerSignature(row)) {
		row.style.removeProperty("display")
		unmarkHidden(row)
	} else if (row.style.display !== "none") {
		row.style.setProperty("display", "none", "important")
	}
}

/**
 * Take confidently incoming rows out of layout. Nodes stay in the DOM so Instagram
 * can still virtualize them, but they stop costing paint while own messages are unsended.
 * Only rows near the pane are examined. All boxes are read before the first row is hidden,
 * because each hidden row makes the next read lay the whole thread out again.
 *
 * @param {Element} root
 * @param {Window} window
 * @returns {number}
 */
export function hideIncomingMessages(root, window) {
	const inner = messageList(root)
	if (!inner) {
		return 0
	}
	const near = root.getBoundingClientRect().height > 0 ? rowsNearScreen(root, window) : [...inner.children]
	near.forEach(checkHiddenRow)
	const incoming = near.filter(row => !row.hasAttribute("data-idmu-hidden-incoming") && isConfidentlyIncoming(row, window))
	for (const row of incoming) {
		row.setAttribute("data-idmu-hidden-incoming", "")
		row.setAttribute("data-idmu-hide-sig", rowMarkerSignature(row))
		row.setAttribute("data-idmu-prev-display", row.style.display || "")
		row.style.setProperty("display", "none", "important")
	}
	return incoming.length
}

/**
 * @param {Window} window
 */
export function showHiddenIncoming(window) {
	for (const row of window.document.querySelectorAll("[data-idmu-hidden-incoming]")) {
		if (row.hasAttribute("data-idmu-collapsed-unavailable")) {
			unmarkHidden(row)
			continue
		}
		row.style.removeProperty("display")
		const previous = row.getAttribute("data-idmu-prev-display")
		if (previous) {
			row.style.display = previous
		}
		unmarkHidden(row)
	}
}

/**
 * Put one hidden row on screen while its reaction is removed.
 * Bringing them all back at once pushes the rest of the page out of view.
 *
 * @param {Element} row
 * @returns {function(): void} Hides the row again
 */
export function revealIncomingRow(row) {
	if (!row.hasAttribute("data-idmu-hidden-incoming")) {
		return () => {}
	}
	row.style.removeProperty("display")
	const previous = row.getAttribute("data-idmu-prev-display")
	if (previous) {
		row.style.display = previous
	}
	return () => {
		if (row.hasAttribute("data-idmu-hidden-incoming")) {
			row.setAttribute("data-idmu-hide-sig", rowMarkerSignature(row))
			row.style.setProperty("display", "none", "important")
		}
	}
}
