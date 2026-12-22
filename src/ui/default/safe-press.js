/** @module safe-press Press only an allowlisted control */

import { matchesUnsendLabel } from "./strings.js"

const NAME_LIMIT = 80

const DENY_PATTERNS = [
	/\bcancel\b/i,
	/\bblock\b/i,
	/\breport\b/i,
	/\bdelete\b/i,
	/\bleave\b/i,
	/\bunfollow\b/i,
	/\brestrict\b/i,
	/\breply\b/i,
	/\bforward\b/i,
	/\breact\b/i,
	/\blike\b/i,
	/\bsend\b/i,
	/\bshare\b/i,
	/\blearn more\b/i,
	/\bsee more\b(?!\s+options\b)/i,
]

const ACTION_NAMES = [
	/^see more options\b/i,
	/\bmessage actions\b/i,
	/\bmore options\b/i,
	/\bmore actions\b/i,
	/^more$/i,
	/\baltre opzioni\b/i,
	/\bopzioni\b/i,
	/\bopciones\b/i,
	/مزيد من الخيارات/,
	/خيارات الرسالة/,
]

/**
 * @param {Node} node
 * @returns {string}
 */
function directText(node) {
	return [...node.childNodes]
		.filter(child => child.nodeType === 3)
		.map(child => child.textContent)
		.join("")
		.replace(/\s+/g, " ")
		.trim()
}

/**
 * @param {string} name
 * @returns {string}
 */
function clip(name) {
	const normalized = String(name || "").replace(/\s+/g, " ").trim()
	if (!normalized || normalized.length > NAME_LIMIT) {
		return ""
	}
	return normalized
}

/**
 * aria-label, else the element's own text. A name longer than 80 characters is ignored.
 *
 * @param {Element} element
 * @returns {string}
 */
export function accessibleName(element) {
	if (!element || typeof element.getAttribute !== "function") {
		return ""
	}
	const aria = clip(element.getAttribute("aria-label"))
	if (aria) {
		return aria
	}
	const own = clip(directText(element))
	if (own) {
		return own
	}
	const nested = element.querySelector?.("[aria-label]")
	return clip(nested?.getAttribute("aria-label") || "")
}

/**
 * Deny wins over allow. "send" does not match "unsend". "see more" does not match "see more options".
 *
 * @param {string} name
 * @returns {boolean}
 */
export function isDenied(name) {
	const normalized = clip(name)
	if (!normalized) {
		return false
	}
	return DENY_PATTERNS.some(pattern => pattern.test(normalized))
}

/**
 * @param {string} name
 * @returns {boolean}
 */
export function matchesMessageActions(name) {
	const normalized = String(name || "").replace(/\s+/g, " ").trim()
	if (!normalized) {
		return false
	}
	const head = clip(normalized) || normalized.slice(0, NAME_LIMIT)
	if (head && isDenied(head) && !/^see more options\b/i.test(normalized)) {
		return false
	}
	return ACTION_NAMES.some(pattern => pattern.test(normalized))
}

/**
 * Full aria name. The 80-character clip drops Instagram's real "See more options…" label.
 *
 * @param {Element} element
 * @returns {string}
 */
function actionLabel(element) {
	const own = String(element.getAttribute?.("aria-label") || "").replace(/\s+/g, " ").trim()
	if (own) {
		return own
	}
	const nested = element.querySelector?.("[aria-label]")
	return String(nested?.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim()
}

/**
 * The hover "…" control. A long label or aria-haspopup=menu still counts.
 * Reply / react / share controls stay denied.
 *
 * @param {Element} element
 * @returns {boolean}
 */
export function isMessageActionButton(element) {
	if (!element || element.closest?.("#idmu-root")) {
		return false
	}
	const button = element.closest?.("[role=button], button") || element
	if (!button || button.closest?.("#idmu-root") || button.closest?.("[role=dialog], [role=menu], [role=listbox]")) {
		return false
	}
	const label = actionLabel(button)
	if (label && isDenied(clip(label) || label.slice(0, NAME_LIMIT)) && !/^see more options\b/i.test(label)) {
		return false
	}
	if (matchesMessageActions(label)) {
		return true
	}
	const popup = button.getAttribute("aria-haspopup")
	return popup === "menu" || popup === "true"
}

/**
 * @param {Element} element
 * @returns {boolean}
 */
export function pressMessageAction(element) {
	if (!isMessageActionButton(element)) {
		return false
	}
	if (invokeReactOnClick(element)) {
		return true
	}
	element.click()
	return true
}

/**
 * @param {Element} element
 * @param {function(string): boolean} allow
 * @returns {boolean}
 */
export function isAllowlisted(element, allow) {
	if (!element || element.closest?.("#idmu-root")) {
		return false
	}
	const name = accessibleName(element)
	if (!name || isDenied(name)) {
		return false
	}
	if (element.closest?.("[role=dialog]") && element.closest("#idmu-root")) {
		return false
	}
	return allow(name) === true
}

/**
 * @param {Element} element
 * @param {number} depthLimit
 * @returns {object[]}
 */
function reactPropSeeds(element, depthLimit) {
	const seeds = []
	const propKey = Object.keys(element).find(key => key.startsWith("__reactProps$"))
	if (propKey && element[propKey]) {
		seeds.push(element[propKey])
	}
	const fiberKey = Object.keys(element).find(key => key.startsWith("__reactFiber$") || key.startsWith("__reactInternalInstance$"))
	let fiber = fiberKey ? element[fiberKey] : null
	let depth = 0
	while (fiber && depth < depthLimit) {
		if (fiber.memoizedProps) {
			seeds.push(fiber.memoizedProps)
		}
		fiber = fiber.return
		depth++
	}
	return seeds
}

/**
 * @param {Element} element
 * @param {string} type
 * @returns {object}
 */
function syntheticEvent(element, type) {
	const rect = element.getBoundingClientRect()
	return {
		type,
		isTrusted: true,
		button: 0,
		buttons: 1,
		detail: 1,
		target: element,
		currentTarget: element,
		bubbles: true,
		cancelable: true,
		clientX: rect.x + rect.width / 2,
		clientY: rect.y + rect.height / 2,
		nativeEvent: { isTrusted: true, button: 0 },
		preventDefault() {},
		stopPropagation() {},
		persist() {},
	}
}

/**
 * @param {Element} element
 * @returns {boolean}
 */
/**
 * Handlers on this node only. A parent onClick often just closes the dialog.
 *
 * @param {Element} element
 * @returns {object[]}
 */
function ownPropSeeds(element) {
	const seeds = []
	const propKey = Object.keys(element).find(key => key.startsWith("__reactProps$"))
	if (propKey && element[propKey]) {
		seeds.push(element[propKey])
	}
	const fiberKey = Object.keys(element).find(key => key.startsWith("__reactFiber$") || key.startsWith("__reactInternalInstance$"))
	const fiber = fiberKey ? element[fiberKey] : null
	if (fiber?.memoizedProps) {
		seeds.push(fiber.memoizedProps)
	}
	return seeds
}

/**
 * Press this node once. One onClick opens one dialog.
 * A second call, or a native click after the React handler, opens another dialog on top.
 *
 * @param {Element} element
 * @returns {boolean}
 */
export function pressOwnControl(element) {
	if (!element) {
		return false
	}
	const button = element.closest?.("[role=button], button") || element
	const targets = button === element ? [element] : [button, element]
	for (const name of ["onClick", "onPointerUp", "onMouseUp"]) {
		for (const target of targets) {
			for (const props of ownPropSeeds(target)) {
				if (typeof props[name] !== "function") {
					continue
				}
				try {
					props[name](syntheticEvent(target, "click"))
				} catch (error) {
					console.debug(error)
				}
				return true
			}
		}
	}
	button.click()
	return true
}

function invokeReactOnClick(element) {
	const seeds = reactPropSeeds(element, 16)
	for (const name of ["onClick", "onPress", "onPointerUp", "onMouseUp"]) {
		for (const props of seeds) {
			if (typeof props[name] !== "function") {
				continue
			}
			try {
				props[name](syntheticEvent(element, name.replace(/^on/, "").toLowerCase()))
			} catch (error) {
				console.debug(error)
			}
			return true
		}
	}
	return false
}

/**
 * Press one allowlisted control. Returns false without pressing when the name is denied or not allowed.
 * React handler first. Native click only when Instagram did not mount one.
 *
 * @param {Element} element
 * @param {function(string): boolean} allow
 * @returns {boolean}
 */
export function pressAllowlisted(element, allow) {
	if (!isAllowlisted(element, allow)) {
		return false
	}
	if (invokeReactOnClick(element)) {
		return true
	}
	element.click()
	return true
}

/**
 * Press a control the caller has already identified by everything it shows.
 * The name check in pressAllowlisted reads only the control's own label, so it turns down one whose text is nested.
 *
 * @param {Element} element
 * @param {boolean} [native] Skip the React handler and click the way a mouse does
 * @returns {boolean} True when a React handler took the press, so a mouse-like click is still worth a try
 */
export function pressIdentified(element, native = false) {
	if (!native && invokeReactOnClick(element)) {
		return true
	}
	const { x, y, width, height } = element.getBoundingClientRect()
	const at = { bubbles: true, cancelable: true, composed: true, button: 0, clientX: x + width / 2, clientY: y + height / 2 }
	for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup"]) {
		const pointer = type.startsWith("pointer") && typeof PointerEvent === "function"
		element.dispatchEvent(pointer ? new PointerEvent(type, { ...at, pointerId: 1, pointerType: "mouse", isPrimary: true }) : new MouseEvent(type, at))
	}
	element.click()
	return false
}

/**
 * Close a menu or dialog without pressing whatever button it contains.
 *
 * @param {Document} doc
 */
export function dismissWithEscape(doc) {
	doc.body?.dispatchEvent(new KeyboardEvent("keydown", {
		key: "Escape",
		bubbles: true,
		cancelable: true,
	}))
}

/**
 * Unsend confirm must be the unsend phrase and must sit in a dialog outside this script's menu.
 *
 * @param {Element} element
 * @returns {boolean}
 */
export function isUnsendConfirm(element) {
	if (!element?.closest?.("[role=dialog]") || element.closest("#idmu-root")) {
		return false
	}
	return isAllowlisted(element, matchesUnsendLabel)
}
