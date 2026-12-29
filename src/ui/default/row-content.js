/** @module row-content What a chat row holds: whose bubble it is, and its text without the controls around it */

const REACTION_LABEL = /reacted|\breactions?\b|see who|\bremove\b.*\blike\b|تفاعل|الإعجاب|tepki/i
const MEDIA = "img, video, audio, canvas"
const IGNORED_TAGS = new Set(["svg", "title", "time", "style", "script"])
const MEDIA_TAGS = new Set(["img", "video", "audio", "canvas"])
const BUBBLE_DEPTH = 8
const SMALLEST_MEDIA = 48
const SMALLEST_EMOJI_MESSAGE = 24
const GAME_LABEL = /\bpong\b|\bplay\b/i

/**
 * @param {string} text
 * @returns {string}
 */
function squash(text) {
	return String(text || "").replace(/\s+/g, " ").trim()
}

/**
 * Chrome 159 reports a computed `flex-end` as `flow-end`. Both mean the same edge.
 *
 * @param {string} value
 * @returns {boolean}
 */
export function isEndValue(value) {
	return /^(?:(?:un)?safe )?(?:flex-end|flow-end|end)$/.test(value || "")
}

/**
 * @param {string} value
 * @returns {boolean}
 */
export function isStartValue(value) {
	return /^(?:(?:un)?safe )?(?:flex-start|flow-start|start|left)$/.test(value || "")
}

/**
 * @param {string} text
 * @returns {boolean}
 */
export function isEmojiOnly(text) {
	const compact = String(text || "").replace(/[\s\uFE0F\u200D]/g, "")
	if (!compact || compact.length > 16) {
		return false
	}
	// Skin tones and flags are not pictographs of their own.
	return /^[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}]+$/u.test(compact)
}

/**
 * @param {Element} element
 * @returns {boolean}
 */
function isButton(element) {
	return element.tagName === "BUTTON" || element.getAttribute("role") === "button"
}

/**
 * Only emoji, drawn as text or as images, with or without how many people used them.
 *
 * @param {Element} element
 * @returns {boolean}
 */
export function showsOnlyEmoji(element) {
	const pictures = [...element.querySelectorAll("img")].map(image => image.getAttribute("alt") || "?")
	return isEmojiOnly([element.textContent || "", ...pictures].join("").replace(/\d+/g, ""))
}

/**
 * A message that is one emoji can be a button too: pressing it starts emoji pong.
 * It is drawn large. A reaction badge is about as small as the text around it.
 *
 * @param {Element} button
 * @returns {boolean}
 */
export function isEmojiMessage(button) {
	if (!showsOnlyEmoji(button)) {
		return false
	}
	if (GAME_LABEL.test(button.getAttribute("aria-label") || "")) {
		return true
	}
	const picture = button.querySelector("img")
	if (picture) {
		return picture.getBoundingClientRect().height >= SMALLEST_EMOJI_MESSAGE
	}
	const holder = [button, ...button.querySelectorAll("*")].find(element => [...element.childNodes].some(node => node.nodeType === 3 && node.data.trim())) || button
	return parseFloat(button.ownerDocument.defaultView.getComputedStyle(holder).fontSize) >= SMALLEST_EMOJI_MESSAGE
}

/**
 * A reaction badge, not a message that happens to be an emoji.
 *
 * @param {Element} element
 * @returns {boolean}
 */
function isReactionControl(element) {
	if (REACTION_LABEL.test(element.getAttribute("aria-label") || "")) {
		return true
	}
	return isButton(element) && showsOnlyEmoji(element) && !isEmojiMessage(element)
}

/**
 * Hover buttons, badges, and clocks come and go. They are not part of the message.
 *
 * @param {Element} element
 * @returns {boolean}
 */
function isChrome(element) {
	if (IGNORED_TAGS.has(element.tagName.toLowerCase()) || element.hasAttribute("aria-haspopup") || isReactionControl(element)) {
		return true
	}
	if (!isButton(element) || element.querySelector(MEDIA)) {
		return false
	}
	return (element.hasAttribute("aria-label") && !isEmojiMessage(element)) || squash(element.textContent) === ""
}

/**
 * The message itself: its text, and one entry per picture or clip.
 *
 * @param {Element} element
 * @param {number} [limit=200] Characters to read. The default is enough to tell rows apart.
 * @returns {{ text: string, media: string[] }}
 */
export function rowBody(element, limit = 200) {
	const parts = []
	const media = []
	let length = 0
	const visit = (node) => {
		for (const child of node.childNodes) {
			if (length > limit) {
				return
			}
			if (child.nodeType === 3) {
				parts.push(child.data)
				length += child.data.length
			} else if (child.nodeType === 1 && !isChrome(child)) {
				if (MEDIA_TAGS.has(child.tagName.toLowerCase())) {
					media.push((child.getAttribute("src") || "").split("?")[0].slice(-40))
				} else {
					visit(child)
				}
			}
		}
	}
	visit(element)
	return { text: squash(parts.join(" ")), media }
}

/**
 * "media" is a photo, video, voice message, or shared post. "text" is words or emoji.
 * An empty string means it could not be told, and the caller should leave the row alone.
 *
 * @param {Element} row
 * @returns {"text"|"media"|""}
 */
export function messageKind(row) {
	let emoji = false
	for (const element of row.querySelectorAll(MEDIA)) {
		const alt = element.getAttribute("alt") || ""
		if (element.closest("[aria-label*='reaction' i]")) {
			continue
		}
		// Instagram can draw an emoji as an image.
		if (isEmojiOnly(alt)) {
			emoji = true
			continue
		}
		const { width } = element.getBoundingClientRect()
		// An avatar or a "seen" picture is not what was sent.
		if (/profile (?:picture|photo)/i.test(alt) || (width > 0 && width < SMALLEST_MEDIA)) {
			continue
		}
		return "media"
	}
	const { text } = rowBody(row)
	if (/^\d{1,2}:\d{2}$/.test(text) && row.querySelector("svg")) {
		// The length of a voice message, or someone typing a time.
		return row.querySelector("[aria-label^='play' i], [aria-label*='voice' i], [aria-label*='audio' i]") ? "media" : ""
	}
	return text || emoji ? "text" : ""
}

/**
 * Where the words themselves are. The boxes around them are often as wide as the pane.
 *
 * @param {Element} element
 * @returns {{ left: number, right: number, width: number }|null} Null when the page has no layout to measure
 */
export function textBox(element) {
	const doc = element.ownerDocument
	const walker = doc.createTreeWalker(element, 4)
	const range = doc.createRange()
	let left = Infinity
	let right = -Infinity
	while (walker.nextNode()) {
		if (!walker.currentNode.data.trim() || walker.currentNode.parentElement.closest("svg")) {
			continue
		}
		range.selectNodeContents(walker.currentNode)
		const rect = typeof range.getBoundingClientRect === "function" ? range.getBoundingClientRect() : null
		if (rect?.width) {
			left = Math.min(left, rect.left)
			right = Math.max(right, rect.right)
		}
	}
	return right > left ? { left, right, width: right - left } : null
}

/**
 * Key React gave this row. A row that is unmounted and mounted again keeps it.
 *
 * @param {Element} row
 * @returns {string}
 */
export function rowKey(row) {
	const name = Object.keys(row).find(key => key.startsWith("__reactFiber$"))
	let fiber = name ? row[name] : null
	for (let depth = 0; fiber && depth < 8; depth++) {
		if (fiber.key !== null && fiber.key !== undefined) {
			return String(fiber.key)
		}
		fiber = fiber.return
		if (fiber?.stateNode?.nodeType === 1) {
			break
		}
	}
	return ""
}

/**
 * True when an end-aligned box holds a message. Their reaction badge is end-aligned too.
 *
 * @param {Element} element
 * @returns {boolean}
 */
function holdsMessage(element) {
	const { text, media } = rowBody(element)
	if (media.length > 0) {
		return true
	}
	if (text) {
		return !(text.length < 48 && REACTION_LABEL.test(text) && element.querySelector("button, [role=button]"))
	}
	// A sticker or a like can be a bare drawing. A box of buttons is a toolbar or a badge.
	return element.childElementCount > 0 && !element.querySelector("button, [role=button]")
}

/**
 * Your bubble is pushed to the end edge. A start-aligned sibling does not cancel that.
 *
 * @param {Element} row
 * @param {Window} window
 * @returns {boolean}
 */
export function hasOwnBubble(row, window) {
	const queue = [{ el: row, depth: 0 }]
	for (let index = 0; index < queue.length; index++) {
		const { el, depth } = queue[index]
		const style = window.getComputedStyle(el)
		const pushed = isEndValue(style.justifyContent) || isEndValue(style.alignSelf)
			|| style.marginLeft === "auto" || style.marginInlineStart === "auto"
		if (pushed && holdsMessage(el)) {
			return true
		}
		if (depth < BUBBLE_DEPTH) {
			for (const child of el.children) {
				if (!isChrome(child)) {
					queue.push({ el: child, depth: depth + 1 })
				}
			}
		}
	}
	return false
}
