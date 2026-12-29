/** @module reaction-lookup Find and clear the viewer's reaction on someone else's message */

import { getMessagesInnerContainer, isSentByCurrentUser, releaseStaleRowMarkers, rowsOnScreen } from "./dom-lookup.js"
import { hasOwnBubble, isEmojiMessage, isEmojiOnly, showsOnlyEmoji } from "./row-content.js"
import { pressIdentified } from "./safe-press.js"

const REMOVAL_LABEL = /remove\b.*\b(reaction|like)\b|you reacted|your reaction|tap to remove|double[- ]?tap to remove|\bunlike\b|press to remove|إزالة التفاعل|إزالة الإعجاب|اضغط للإزالة|انقر للإزالة|اضغط مرتين|tepkiyi kaldır|beğeniyi kaldır/i
const OPENER_LABEL = /^(?:react\b|emoji$|(?:add|send|choose|leave) (?:an? |your )?(?:reaction|emoji))/i
const CHIP_LABEL = /reacted|\breactions?\b|see who|تفاعل|الإعجاب|tepki/i
const CONFIRM_CONTROLS = "button, [role=button], [role=menuitem], [role=option]"
const CONFIRM_TEXT_MAX = 120
const CONFIRM_LABEL = /select to remove|tap to remove|press to remove|click to remove|double[- ]?tap to remove|remove your reaction|remove reaction|toca para eliminar|selecciona(?:r)? para eliminar|appuyer pour supprimer|s[eé]lectionner pour supprimer|zum entfernen|toque para remover|tocar para remover|kald[ıi]rmak i[cç]in|إزالة التفاعل|اضغط للإزالة|انقر للإزالة|لإزالة|tepkiyi kaldır|beğeniyi kaldır/i

/**
 * @param {Element} element
 * @returns {string}
 */
function accessibleName(element) {
	return `${element.getAttribute("aria-label") || ""} ${element.getAttribute("aria-description") || ""}`.replace(/\s+/g, " ").trim()
}

/**
 * @param {number} ms
 * @returns {Promise<void>}
 */
function delay(ms) {
	return new Promise(resolve => setTimeout(resolve, ms))
}

/**
 * Incoming row. An end-aligned reaction badge does not make the row outgoing.
 *
 * @param {Element} row
 * @param {Window} window
 * @returns {boolean}
 */
export function isIncomingMessage(row, window) {
	return !hasOwnBubble(row, window)
}

/**
 * Rows hidden by "Hide their messages" that sit between, or right beside, the rows on screen.
 * They have no box of their own, so scrolling never brings them into view.
 *
 * @param {Element[]} rows
 * @param {Set<Element>} onScreen
 * @returns {Element[]}
 */
function hiddenAmong(rows, onScreen) {
	const found = new Set()
	const sweep = (ordered) => {
		let beside = onScreen.size === 0
		for (const row of ordered) {
			if (!row.hasAttribute("data-idmu-hidden-incoming")) {
				beside = onScreen.has(row) || (beside && row.style.display === "none")
			} else if (beside) {
				found.add(row)
			}
		}
	}
	sweep(rows)
	sweep([...rows].reverse())
	return [...found]
}

/**
 * Their messages in view that still have to be checked for your reaction, newest first.
 *
 * @param {Element} root
 * @param {Window} window
 * @returns {Element[]}
 */
export function listIncomingRows(root, window) {
	const visible = rowsOnScreen(root, window)
	const hidden = hiddenAmong([...getMessagesInnerContainer(root).children], new Set(visible))
	return [...visible, ...hidden].filter(row => {
		releaseStaleRowMarkers(row)
		if (row.hasAttribute("data-idmu-reaction-done")) {
			return false
		}
		const text = (row.textContent || "").replace(/\s+/g, " ").trim().toLocaleLowerCase()
		if (text === "seen" || text === "active now" || text.startsWith("you unsent")) {
			return false
		}
		return row.childNodes.length > 0 && !isSentByCurrentUser(row, window)
	})
}

/**
 * @param {Node} node
 * @returns {string}
 */
function directText(node) {
	return [...node.childNodes].filter(child => child.nodeType === 3).map(child => child.textContent).join("").replace(/\s+/g, " ").trim()
}

/**
 * @param {Element} element
 * @returns {string}
 */
function labelOf(element) {
	return accessibleName(element) || directText(element)
}

/**
 * @param {Element} element
 * @returns {Element}
 */
function clickable(element) {
	return element.closest("button, [role=button], [role=menuitem], [role=option]") || element
}

/**
 * @param {Element} target
 */
function dispatchHoverIn(target) {
	const rect = target.getBoundingClientRect()
	const opts = {
		bubbles: true,
		cancelable: true,
		clientX: rect.x + rect.width / 2,
		clientY: rect.y + rect.height / 2,
		pointerId: 1,
		pointerType: "mouse",
	}
	target.dispatchEvent(new PointerEvent("pointerover", opts))
	target.dispatchEvent(new PointerEvent("pointermove", opts))
	target.dispatchEvent(new MouseEvent("mouseover", opts))
	target.dispatchEvent(new MouseEvent("mousemove", opts))
}

/**
 * Instagram ignores untrusted hover. Call the React listener so the reaction chip mounts.
 *
 * @param {Element} element
 */
function invokeReactHover(element) {
	const seeds = reactPropSeeds(element, 4)
	for (const props of seeds) {
		for (const name of ["onPointerEnter", "onPointerOver", "onMouseEnter", "onMouseOver"]) {
			if (typeof props[name] !== "function") {
				continue
			}
			try {
				props[name](syntheticEvent(element, name.replace(/^on/, "").toLowerCase()))
			} catch (error) {
				console.debug(error)
			}
		}
	}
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
 * Everything the element shows or is named, however deep. Instagram nests the text, and can draw an emoji as an image.
 *
 * @param {Element} element
 * @returns {string}
 */
function shownText(element) {
	const named = [element, ...element.querySelectorAll("[aria-label], [aria-description]")].map(accessibleName)
	const pictures = [...element.querySelectorAll("img[alt]")].map(image => image.getAttribute("alt"))
	return [...named, element.textContent || "", ...pictures].join(" ").replace(/\s+/g, " ").trim()
}

/**
 * Existing reaction badge on a message. The "React" button adds a reaction, so it is not a chip.
 *
 * @param {Element} row
 * @returns {Element|null}
 */
function findReactionChip(row) {
	return chipInside(row) || chipBeside(row)
}

/**
 * The badge often sits on the row beside the bubble, not inside the message node.
 *
 * @param {Element} row
 * @returns {Element|null}
 */
function chipBeside(row) {
	for (const sibling of [row.previousElementSibling, row.nextElementSibling]) {
		if (!sibling) {
			continue
		}
		const text = (sibling.textContent || "").replace(/\s+/g, " ").trim()
		if (text.length > 48) {
			continue
		}
		const chip = chipInside(sibling)
		if (chip) {
			return chip
		}
	}
	return null
}

/**
 * @param {Element} row
 * @returns {Element|null}
 */
function chipInside(row) {
	const controls = [...row.querySelectorAll("button, [role=button], [aria-label*='reaction' i], [aria-label*='reacted' i], [aria-label*='تفاعل' i]")]
	const skip = /more options|unsend|message actions|reply|forward|copy|report/i
	const labeledRemove = controls.find(control => REMOVAL_LABEL.test(labelOf(control)) && !control.closest("#idmu-root"))
	if (labeledRemove) {
		return clickable(labeledRemove)
	}
	const labeledChip = controls.find(control => {
		if (control.closest("#idmu-root")) {
			return false
		}
		const name = labelOf(control)
		if (!name || skip.test(name) || OPENER_LABEL.test(name)) {
			return false
		}
		return CHIP_LABEL.test(name)
	})
	if (labeledChip) {
		return clickable(labeledChip)
	}
	return controls.find(control => {
		if (control.closest("#idmu-root") || /^(?:menu|true)$/.test(control.getAttribute("aria-haspopup") || "")) {
			return false
		}
		if (control.tagName !== "BUTTON" && control.getAttribute("role") !== "button") {
			return false
		}
		const name = labelOf(control)
		if (name && !isEmojiOnly(name.replace(/\d+/g, ""))) {
			return false
		}
		return showsOnlyEmoji(control) && !isEmojiMessage(control)
	}) || null
}

/**
 * @param {Element} row
 * @returns {boolean}
 */
export function hasReactionChip(row) {
	return Boolean(findReactionChip(row))
}

/**
 * @param {Element} node
 * @returns {boolean}
 */
function isConfirmNode(node) {
	const role = node.getAttribute("role")
	const control = node.tagName === "BUTTON" || role === "button" || role === "menuitem" || role === "option"
	if (!control) {
		return false
	}
	const text = shownText(node)
	return text.length <= CONFIRM_TEXT_MAX && CONFIRM_LABEL.test(text)
}

/**
 * The removal entry when Instagram gives it no role: the element that carries the words, or the part of it that takes the click.
 *
 * @param {Element} scope
 * @param {function(Element): boolean} allowed
 * @returns {Element|null}
 */
function findPlainConfirm(scope, allowed) {
	const leaf = [scope, ...scope.querySelectorAll("*")].find(node => {
		const text = directText(node)
		return text !== "" && text.length <= 48 && CONFIRM_LABEL.test(text) && allowed(node)
	})
	return leaf ? leaf.closest("button, [role=button], [role=menuitem], [role=option], [role=listitem], [tabindex='0']") || leaf : null
}

/**
 * "Select to Remove" is what Instagram persists. It often is not a dialog.
 * An open dialog or menu is searched first. The thread itself is skipped, so a chat line with the same words is not clicked.
 *
 * @param {Document} doc
 * @param {Element} chip
 * @param {Element} row
 * @param {Iterable<Element>} added What appeared on the page since the badge was pressed
 * @returns {Element|null}
 */
function findConfirm(doc, chip, row, added) {
	const list = row.parentElement
	const allowed = (node) => node !== chip && !chip.contains(node) && !node.closest("#idmu-root")
	const accepts = (node) => allowed(node) && isConfirmNode(node)
	for (const popup of openPopups(doc)) {
		const match = [...popup.querySelectorAll(CONFIRM_CONTROLS)].find(accepts) || findPlainConfirm(popup, allowed)
		if (match) {
			return clickable(match)
		}
	}
	const outside = [...doc.querySelectorAll(CONFIRM_CONTROLS)].find(node => !list?.contains(node) && accepts(node))
	const pick = outside || [...row.querySelectorAll(CONFIRM_CONTROLS)].find(accepts)
	if (pick) {
		return clickable(pick)
	}
	for (const element of added) {
		// Only new parts of the page, and never the thread, so nobody's message is pressed for its words.
		const plain = element.isConnected && !list?.contains(element) ? findPlainConfirm(element, allowed) : null
		if (plain) {
			return plain
		}
	}
	return null
}

/**
 * @param {Document} doc
 * @returns {Element[]}
 */
function openPopups(doc) {
	return [...doc.querySelectorAll("[role=dialog], [role=menu], [role=listbox]")].filter(popup => !popup.closest("#idmu-root"))
}

/**
 * Press the badge and wait for the removal entry.
 * A reaction list that has settled without one holds only other people's reactions.
 *
 * @param {Document} doc
 * @param {Element} chip
 * @param {Element} row
 * @param {function(): boolean} cleared
 * @param {AbortSignal} [signal]
 * @returns {Promise<{ confirm: Element|null, listed: boolean }>}
 */
async function openReaction(doc, chip, row, cleared, signal) {
	const added = new Set()
	const observer = new doc.defaultView.MutationObserver(records => {
		for (const record of records) {
			record.addedNodes.forEach(node => node.nodeType === 1 && added.add(node))
		}
	})
	observer.observe(doc.body, { childList: true, subtree: true })
	const before = new Set(openPopups(doc))
	let settled = 0
	try {
		const mayRetry = pressIdentified(chip)
		for (let attempt = 0; attempt < 60 && !signal?.aborted; attempt++) {
			const confirm = findConfirm(doc, chip, row, added)
			if (confirm) {
				return { confirm, listed: true }
			}
			if (cleared()) {
				break
			}
			const popups = openPopups(doc).filter(popup => !before.has(popup))
			const ready = popups.some(popup => (popup.textContent || "").trim()) && !popups.some(popup => popup.querySelector("[role=progressbar]"))
			settled = ready ? settled + 1 : 0
			if (settled >= 8) {
				return { confirm: null, listed: true }
			}
			if (mayRetry && !popups.length && attempt === 15 && chip.isConnected) {
				// Nothing opened. The handler that was called may want a real event.
				pressIdentified(chip, true)
			}
			if (!popups.length && attempt >= 40) {
				break
			}
			await delay(50)
		}
		return { confirm: null, listed: false }
	} finally {
		observer.disconnect()
	}
}

/**
 * @param {Element} chip
 * @returns {boolean}
 */
function isHidden(chip) {
	const style = chip.ownerDocument.defaultView.getComputedStyle(chip)
	return style.display === "none" || style.visibility === "hidden"
}

/**
 * Tells when your reaction has left the message. React can replace the badge with an identical one,
 * so a badge that left the page is not enough.
 *
 * @param {Element} row
 * @param {Element} chip
 * @returns {function(boolean=): boolean} Pass true once removal was asked for. Any change to the badge counts then, because someone else's reaction can stay on it.
 */
function watchBadge(row, chip) {
	const host = [row, row.previousElementSibling, row.nextElementSibling].find(element => element?.contains(chip)) || row
	const before = shownText(chip)
	return (asked = false) => {
		if (!host.isConnected) {
			return asked
		}
		const now = chip.isConnected ? chip : chipInside(host)
		if (!now || isHidden(now)) {
			return true
		}
		const text = shownText(now)
		return asked ? text !== before : !(CHIP_LABEL.test(text) || REMOVAL_LABEL.test(text) || showsOnlyEmoji(now))
	}
}

/**
 * Shape of a control with nobody's words in it, for a bug report.
 *
 * @param {Element} element
 * @param {number} [depth=0]
 * @returns {string}
 */
function outline(element, depth = 0) {
	const attributes = ["role", "tabindex", "aria-haspopup"].filter(name => element.hasAttribute(name)).map(name => `${name}=${element.getAttribute(name)}`)
	const label = element.hasAttribute("aria-label") ? ["aria-label"] : []
	const text = directText(element) ? ["text"] : []
	const children = depth < 6 ? [...element.children].slice(0, 6).map(child => outline(child, depth + 1)) : []
	return `${element.tagName.toLowerCase()}[${[...attributes, ...label, ...text].join(" ")}]${children.length ? `(${children.join(",")})` : ""}`
}

/**
 * @param {Document} doc
 */
function dismissPopup(doc) {
	if (!doc.querySelector("[role=dialog], [role=menu], [role=listbox]")) {
		return
	}
	doc.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }))
}

/**
 * @param {function(boolean=): boolean} cleared
 * @param {number} ms
 * @returns {Promise<boolean>}
 */
async function waitUntilCleared(cleared, ms) {
	for (let waited = 0; waited < ms; waited += 60) {
		if (cleared(true)) {
			return true
		}
		await delay(60)
	}
	return cleared(true)
}

/**
 * Hover a row so a badge that Instagram mounts late is there to be found.
 *
 * @param {Element} row
 * @returns {Promise<boolean>}
 */
export async function revealsReaction(row) {
	if (hasReactionChip(row)) {
		return true
	}
	dispatchHoverIn(row)
	invokeReactHover(row)
	await delay(40)
	return hasReactionChip(row)
}

/**
 * Remove the viewer's reaction from an incoming message.
 * The badge click only opens the menu. "Select to Remove" is the click Instagram stores.
 * Escape is not sent after that click, so the removal is not cancelled.
 *
 * "none": no reaction here. "others": only other people's. "missed": the badge did not respond, so it is worth another try.
 *
 * @param {Element} row
 * @param {Window} window
 * @param {AbortSignal} [signal]
 * @returns {Promise<"removed"|"refused"|"none"|"others"|"missed">}
 */
export async function removeOwnReaction(row, window, signal) {
	if (signal?.aborted || !isIncomingMessage(row, window)) {
		return "none"
	}
	if (!await revealsReaction(row) || signal?.aborted) {
		return "none"
	}
	const chip = findReactionChip(row)
	const doc = row.ownerDocument
	const cleared = watchBadge(row, chip)
	const directRemoval = REMOVAL_LABEL.test(labelOf(chip))
	const { confirm, listed } = await openReaction(doc, chip, row, cleared, signal)
	if (signal?.aborted) {
		dismissPopup(doc)
		return "missed"
	}
	if (confirm) {
		const mayRetry = pressIdentified(confirm)
		if (await waitUntilCleared(cleared, 900)) {
			return "removed"
		}
		if (mayRetry && confirm.isConnected && !signal?.aborted) {
			// The entry is still open, so that press did nothing.
			pressIdentified(confirm, true)
		}
		if (await waitUntilCleared(cleared, 1500)) {
			return "removed"
		}
		dismissPopup(doc)
		return "refused"
	}
	if (cleared()) {
		return "removed"
	}
	if (directRemoval) {
		return await waitUntilCleared(cleared, 600) ? "removed" : "refused"
	}
	if (!listed) {
		console.warn("idmu: a reaction badge did not open.", outline(chip))
	}
	dismissPopup(doc)
	return listed ? "others" : "missed"
}
