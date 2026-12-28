/** @module thread-notice Lines Instagram writes in the chat by itself: calls, screenshots, emoji pong scores, and the like */

import { parseDateHeading } from "./message-time.js"
import { hasOwnBubble, textBox } from "./row-content.js"
import { isNoticeText } from "./strings.js"

const LINE_MAX = 160
const CALL_BACK = /^(?:call (?:back|again)|معاودة الاتصال)$/i

/**
 * @param {Element} row
 * @returns {string}
 */
function lineOf(row) {
	return (row.textContent || "").replace(/\s+/g, " ").trim()
}

/**
 * Notices are centred. A message leans to one side.
 *
 * @param {Element} row
 * @returns {boolean|null} Null when the page has no layout to measure
 */
function isCentred(row) {
	const text = textBox(row)
	const box = row.getBoundingClientRect()
	if (!text || !box.width) {
		return null
	}
	return text.width <= box.width * 0.9 && Math.abs((text.left + text.right) / 2 - (box.left + box.right) / 2) <= box.width * 0.05
}

/**
 * A call, a screenshot, or another line that nobody typed.
 * Someone can type "Audio call ended" too, so a line that leans to one side is a message.
 *
 * @param {Element} row
 * @returns {boolean}
 */
export function isNotice(row) {
	const text = lineOf(row)
	if (!text || text.length > LINE_MAX || !isNoticeText(text)) {
		return false
	}
	if ([...row.querySelectorAll("button, [role=button]")].some(button => CALL_BACK.test(lineOf(button)))) {
		return true
	}
	return isCentred(row) !== false && !hasOwnBubble(row, row.ownerDocument.defaultView)
}

/**
 * Any short centred line that is not a date, whatever its language, and a notice drawn as a card on their side. Used only when the chat refuses to scroll past it.
 *
 * @param {Element} row
 * @returns {boolean}
 */
export function isPassable(row) {
	const text = lineOf(row)
	if (text.length <= LINE_MAX && isNoticeText(text)) {
		return !hasOwnBubble(row, row.ownerDocument.defaultView)
	}
	if (!text || text.length > LINE_MAX || row.querySelector("img, video, audio, canvas, time")) {
		return false
	}
	if (parseDateHeading(text) || /\d{1,2}:\d{2}|\b(?:19|20)\d{2}\b/.test(text)) {
		return false
	}
	return isCentred(row) === true && !hasOwnBubble(row, row.ownerDocument.defaultView)
}
