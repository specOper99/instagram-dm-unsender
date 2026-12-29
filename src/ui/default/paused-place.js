/** @module paused-place Remember where a run was, so someone can use the chat while it is paused */

import { findMessagesWrapper, getMessagesInnerContainer, rowsOnScreen, stampRowMarker } from "./dom-lookup.js"
import { collapseUnavailableCards, scrollMetrics } from "./page-scroll.js"

/**
 * @param {Element} root
 * @param {Window} window
 * @returns {number} Distance from the newest edge. Older pages that load do not change it.
 */
function fromNewest(root, window) {
	return scrollMetrics(root, window).newest - root.scrollTop
}

/**
 * Rows that were not there before and sit below everything that was: sent or received during the pause.
 *
 * @param {Element} root
 * @param {Set<Element>} known
 * @returns {Element[]}
 */
function newerRows(root, known) {
	const boxes = [...getMessagesInnerContainer(root).children]
		.map(row => ({ row, box: row.getBoundingClientRect() }))
		.filter(({ box }) => box.height > 0)
	const old = boxes.filter(({ row }) => known.has(row))
	if (old.length === 0) {
		return []
	}
	const lowest = Math.max(...old.map(({ box }) => box.bottom))
	return boxes.filter(({ row, box }) => !known.has(row) && box.bottom > lowest).map(({ row }) => row)
}

/**
 * @param {Window} window
 * @returns {function(): void} Goes back to this place, and protects messages sent since
 */
export function rememberPlace(window) {
	const root = findMessagesWrapper(window)
	if (!root) {
		return () => {}
	}
	const known = new Set(getMessagesInnerContainer(root).children)
	const top = root.getBoundingClientRect().top
	const seen = rowsOnScreen(root, window).reverse().map(row => ({ row, offset: row.getBoundingClientRect().top - top }))
	const distance = fromNewest(root, window)
	return () => {
		const now = root.isConnected ? root : findMessagesWrapper(window)
		if (!now) {
			return
		}
		if (now === root) {
			for (const row of newerRows(root, known)) {
				row.setAttribute("data-idmu-keep", "")
				stampRowMarker(row)
			}
			collapseUnavailableCards(root)
		}
		const anchor = now === root ? seen.find(({ row }) => row.isConnected && row.getBoundingClientRect().height > 0) : null
		// Twice, because rows that were never drawn only get their real height once they are near.
		for (let pass = 0; pass < 2; pass++) {
			now.scrollTop += anchor
				? anchor.row.getBoundingClientRect().top - now.getBoundingClientRect().top - anchor.offset
				: fromNewest(now, window) - distance
		}
		now.dispatchEvent(new window.Event("scroll", { bubbles: true }))
	}
}
