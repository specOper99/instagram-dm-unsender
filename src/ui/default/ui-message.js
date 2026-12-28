/** @module ui-message UI element representing a message */

import UIComponent from "../ui-component.js"

import * as strings from "./strings.js"
import { isRowCleared } from "./dom-lookup.js"
import { rowBody } from "./row-content.js"
import { dismissWithEscape, isAllowlisted, isUnsendConfirm, pressOwnControl } from "./safe-press.js"

const CONFIRM_TIMEOUT_MS = 5000
const CONFIRM_POLL_MS = 50

/**
 * Dispatches pointer and mouse hover events on a target element.
 * Instagram's React uses pointer events internally; mouse events alone are insufficient.
 *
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
	target.dispatchEvent(new PointerEvent("pointerenter", { ...opts, bubbles: false }))
	target.dispatchEvent(new PointerEvent("pointerover", opts))
	target.dispatchEvent(new PointerEvent("pointermove", opts))
	target.dispatchEvent(new MouseEvent("mouseenter", { ...opts, bubbles: false }))
	target.dispatchEvent(new MouseEvent("mouseover", opts))
	target.dispatchEvent(new MouseEvent("mousemove", opts))
}

/**
 * Instagram ignores untrusted hover events. Call the React listener directly
 * so the message actions button is mounted.
 *
 * @param {Element} element
 * @param {Set<function>} called Listeners already run. Every child of a row leads to the same ones,
 * and running them once per child makes Instagram render the row dozens of times.
 */
function invokeReactHover(element, called) {
	const fiberKey = Object.keys(element).find(key => key.startsWith("__reactFiber$") || key.startsWith("__reactInternalInstance$"))
	let fiber = fiberKey ? element[fiberKey] : null
	const propKey = Object.keys(element).find(key => key.startsWith("__reactProps$"))
	const seeds = []
	if (propKey && element[propKey]) {
		seeds.push(element[propKey])
	}
	let depth = 0
	while (fiber && depth < 16) {
		if (fiber.memoizedProps) {
			seeds.push(fiber.memoizedProps)
		}
		fiber = fiber.return
		depth++
	}
	for (const props of seeds) {
		for (const name of ["onPointerEnter", "onPointerOver", "onMouseEnter", "onMouseOver"]) {
			if (typeof props[name] !== "function" || called.has(props[name])) {
				continue
			}
			called.add(props[name])
			try {
				props[name]({
					type: name.replace(/^on/, "").toLowerCase(),
					target: element,
					currentTarget: element,
					bubbles: true,
					nativeEvent: {},
					preventDefault() {},
					stopPropagation() {},
					persist() {},
				})
			} catch (error) {
				console.debug(error)
			}
		}
	}
}

/**
 * @param {Element[]} targets
 */
function hoverAll(targets) {
	const called = new Set()
	for (const target of targets) {
		dispatchHoverIn(target)
		invokeReactHover(target, called)
	}
}

/**
 * Find the Unsend menu item by its own name. A parent that contains every menu item does not match.
 *
 * @param {Document} doc
 * @returns {Element|null}
 */
function findUnsendControl(doc) {
	const scopes = [...doc.querySelectorAll("[role=menu], [role=listbox], [role=dialog]")]
	for (const scope of scopes) {
		if (scope.closest("#idmu-root")) {
			continue
		}
		const nodes = scope.querySelectorAll("[role=menuitem], [role=option], [role=button], button")
		for (const node of nodes) {
			if (!isAllowlisted(node, strings.matchesUnsendLabel)) {
				continue
			}
			return node
		}
	}
	return null
}

/**
 * Confirm button whose own name is Unsend, inside a dialog that is not this script's menu.
 *
 * @param {Document} doc
 * @param {Element} unsendButton
 * @returns {Element|null}
 */
/**
 * The actions-menu Unsend item. It sits in a dialog too, and it is not the confirm button.
 *
 * @param {Element} button
 * @param {Element} unsendButton
 * @returns {boolean}
 */
function isMenuControl(button, unsendButton) {
	if (!button || !unsendButton) {
		return false
	}
	return button === unsendButton || button.contains(unsendButton) || unsendButton.contains(button)
}

/**
 * @param {Element} element
 * @returns {string}
 */
function controlName(element) {
	return `${element.getAttribute?.("aria-label") || ""} ${element.textContent || ""}`.replace(/\s+/g, " ").trim().toLocaleLowerCase()
}

/**
 * The Unsend/Cancel modal. The actions menu also has an Unsend button, plus Reply.
 *
 * @param {Element} dialog
 * @returns {boolean}
 */
function isConfirmModal(dialog) {
	const controls = [...dialog.querySelectorAll("button, [role=button]")]
	if (!controls.some(control => isUnsendConfirm(control))) {
		return false
	}
	const names = controls.map(controlName)
	if (names.some(name => /\breply\b|\breact\b|\bforward\b|\bcopy\b/.test(name))) {
		return false
	}
	return names.some(name => /\bcancel\b|إلغاء/.test(name))
}

function findUnsendConfirm(doc, unsendButton) {
	const dialogs = [...doc.querySelectorAll("[role=dialog]")].filter(dialog => !dialog.closest("#idmu-root"))
	for (let index = dialogs.length - 1; index >= 0; index--) {
		const dialog = dialogs[index]
		const buttons = [...dialog.querySelectorAll("button, [role=button]")]
		const match = buttons.find(button => !isMenuControl(button, unsendButton) && isUnsendConfirm(button))
		if (match) {
			return match
		}
	}
	return null
}

/**
 * Confirm modals already on screen. The actions menu is not one of them.
 *
 * @param {Document} doc
 * @returns {Element[]}
 */
function openConfirmDialogs(doc) {
	return [...doc.querySelectorAll("[role=dialog]")].filter(dialog => !dialog.closest("#idmu-root") && isConfirmModal(dialog))
}

/**
 * @param {Document} doc
 * @returns {boolean} True when "Unsend?" is on screen
 */
export function hasOpenConfirm(doc) {
	return openConfirmDialogs(doc).length > 0
}

/**
 * Let the current confirm close. Escape only if it is still up, so the next message does not open a second one.
 *
 * @param {Document} doc
 * @param {AbortSignal} signal
 * @returns {Promise<void>}
 */
async function finishOpenDialogs(doc, signal) {
	for (let attempt = 0; attempt < 8; attempt++) {
		if (signal?.aborted || openConfirmDialogs(doc).length === 0) {
			return
		}
		await new Promise(resolve => setTimeout(resolve, 40))
		if (openConfirmDialogs(doc).length === 0) {
			return
		}
		dismissWithEscape(doc)
	}
}

/**
 * Dispatches pointer and mouse leave events on a target element.
 *
 * @param {Element} target
 */
function dispatchHoverOut(target) {
	const rect = target.getBoundingClientRect()
	const opts = {
		bubbles: true,
		cancelable: true,
		clientX: rect.x + rect.width / 2,
		clientY: rect.y + rect.height / 2,
		pointerId: 1,
		pointerType: "mouse",
	}
	target.dispatchEvent(new PointerEvent("pointerout", opts))
	target.dispatchEvent(new PointerEvent("pointerleave", { ...opts, bubbles: false }))
	target.dispatchEvent(new MouseEvent("mouseout", opts))
	target.dispatchEvent(new MouseEvent("mouseleave", { ...opts, bubbles: false }))
}

class UIMessage extends UIComponent {

	/**
	 * Dismiss any stale dialog or dropdown left from a previous failed workflow.
	 */
	_dismissStaleOverlays() {
		const doc = this.root.ownerDocument
		if (doc.querySelector("[role=dialog], [role=menu], [role=listbox]")) {
			console.debug("Dismissing stale overlay via Escape")
			dismissWithEscape(doc)
		}
	}

	/**
	 * Find the action button within the message row.
	 * Instagram moved aria-label from the button div to a nested SVG/title.
	 * Any match (SVG or div) is walked up to the nearest [role=button] ancestor.
	 *
	 * @param {Element} scope
	 * @returns {Element|null}
	 */
	_findActionButton(scope) {
		for (const sel of strings.LABEL_PATTERNS) {
			const el = scope.querySelector(sel)
			if (!el) {
				continue
			}
			const btn = el.closest("[role=button]") || el.closest("button")
			if (btn && scope.contains(btn)) {
				return btn
			}
			if (el.tagName === "BUTTON" || el.getAttribute("role") === "button") {
				return el
			}
		}
		return scope.querySelector("[role=button][aria-haspopup=menu]")
	}

	/**
	 * @param {AbortController} abortController
	 * @returns {Promise<HTMLButtonElement>}
	 */
	async showActionsMenuButton(abortController) {
		console.debug("Workflow step 1 : showActionsMenuButton", this.root)
		await finishOpenDialogs(this.root.ownerDocument, abortController.signal)
		if (abortController.signal.aborted) {
			return null
		}
		this._dismissStaleOverlays()

		const mounted = this._findActionButton(this.root)
		if (mounted) {
			return mounted
		}

		// Collect all hoverable ancestors from root down to the message bubble.
		// Instagram React listens at intermediate levels (role=group, flex-end wrapper).
		const hoverTargets = [this.root]
		const collectTargets = (el, depth) => {
			if (depth > 8) return
			for (const child of el.children) {
				hoverTargets.push(child)
				collectTargets(child, depth + 1)
			}
		}
		collectTargets(this.root, 0)
		// Hover bubbles, so the row and its innermost element reach every listener between them.
		const innermost = hoverTargets.findLast(el => (el.textContent || "").trim() !== "") || this.root

		// Try up to 3 times — hover events can be flaky
		for (let attempt = 0; attempt < 3; attempt++) {
			if (abortController.signal.aborted) return null

			hoverAll(attempt === 0 ? [...new Set([this.root, innermost])] : hoverTargets)

			await new Promise(resolve => setTimeout(resolve, 100))

			const btn = this._findActionButton(this.root)
			if (btn) {
				console.debug("Workflow step 1 : found action button on attempt", attempt, btn)
				return btn
			}

			console.debug("Workflow step 1 : attempt", attempt, "no button found, retrying...")
			dispatchHoverOut(this.root)
			await new Promise(resolve => setTimeout(resolve, 50))
		}

		// Final fallback: use waitForElement with extended timeout
		const waitAbortController = new AbortController()
		let promiseTimeout
		const abortHandler = () => {
			waitAbortController.abort("showActionsMenuButton step was aborted by the parent process")
			clearTimeout(promiseTimeout)
		}
		abortController.signal.addEventListener("abort", abortHandler)

		hoverAll(hoverTargets)

		try {
			const actionButton = await Promise.race([
				this.waitForElement(
					this.root,
					() => this._findActionButton(this.root),
					waitAbortController
				),
				new Promise((resolve, reject) => {
					promiseTimeout = setTimeout(() => reject("Timeout showActionsMenuButton"), 3000)
				})
			])

			if (actionButton) {
				return actionButton
			}
			return actionButton
		} finally {
			waitAbortController.abort() // Aborting without reason because the reason is the error itself
			clearTimeout(promiseTimeout)
			abortController.signal.removeEventListener("abort", abortHandler)
		}
	}

	/**
	 * @param {AbortController} abortController
	 * @returns {Promise<boolean>}
	 */
	async hideActionMenuButton(abortController) {
		console.debug("hideActionMenuButton", this.root)
		dispatchHoverOut(this.root)

		const noneEl = this.root.querySelector("[role=none]")
		if (noneEl) {
			dispatchHoverOut(noneEl)
		}

		const waitAbortController = new AbortController()
		let promiseTimeout
		let resolveTimeout
		const abortHandler = () => {
			waitAbortController.abort("hideActionMenuButton step was aborted by the parent process")
			clearTimeout(promiseTimeout)
			if (resolveTimeout) {
				resolveTimeout()
			}
		}
		abortController.signal.addEventListener("abort", abortHandler)

		try {
			const result = await Promise.race([
				this.waitForElement(
					this.root,
					() => this._findActionButton(this.root) === null,
					waitAbortController
				),
				new Promise((resolve, reject) => {
					resolveTimeout = resolve
					promiseTimeout = setTimeout(() => reject("Timeout hideActionMenuButton"), 500)
				})
			])
			return result
		} finally {
			waitAbortController.abort() // Aborting without reason because the reason is the error itself
			clearTimeout(promiseTimeout)
			abortController.signal.removeEventListener("abort", abortHandler)
		}
	}

	/**
	 * Opens the actions menu by clicking the action button and waiting for the "Unsend" item.
	 *
	 * @param {HTMLButtonElement} actionButton
	 * @param {AbortController} abortController
	 * @returns {Promise}
	 */
	async openActionsMenu(actionButton, abortController) {
		console.debug("Workflow step 2 : Clicking actionButton and waiting for unsend menu item to appear", actionButton)
		const waitAbortController = new AbortController()
		let promiseTimeout
		const abortHandler = () => {
			waitAbortController.abort("openActionsMenu step was aborted by the parent process")
			clearTimeout(promiseTimeout)
		}
		abortController.signal.addEventListener("abort", abortHandler)

		const isUnsendText = (text) => strings.matchesUnsendLabel(text)

		try {
			const unsendButton = await Promise.race([
				this.clickElementAndWaitFor(
					actionButton,
					this.root.ownerDocument.body,
					(mutations) => {
						const control = findUnsendControl(this.root.ownerDocument)
						if (control) {
							return control
						}
						if (mutations) {
							const addedNodes = [...mutations.map(mutation => [...mutation.addedNodes])].flat().filter(node => node.nodeType === 1 && !this.root.parentElement?.contains(node))
							for (const addedNode of addedNodes) {
								const node = [...addedNode.querySelectorAll("span,div")].find(node => isUnsendText(node.textContent) && node.firstChild?.nodeType === 3)
								if (node) {
									return node
								}
							}
						}
						return null
					},
					waitAbortController
				),
				new Promise((resolve, reject) => {
					promiseTimeout = setTimeout(() => reject("Timeout openActionsMenu"), 3000)
				})
			])
			console.debug("Workflow step 2 : Found unsendButton", unsendButton)
			return unsendButton
		} finally {
			waitAbortController.abort()
			clearTimeout(promiseTimeout)
			abortController.signal.removeEventListener("abort", abortHandler)
		}
	}

	/**
	 * Closes the actions menu.
	 *
	 * @param {HTMLButtonElement} actionButton
	 * @param {HTMLDivElement} actionsMenuElement
	 * @param {AbortController} abortController
	 * @returns {Promise<boolean>}
	 */
	async closeActionsMenu(actionButton, actionsMenuElement, abortController) {
		console.debug("closeActionsMenu")
		const waitAbortController = new AbortController()
		let promiseTimeout
		let resolveTimeout
		const abortHandler = () => {
			waitAbortController.abort("closeActionsMenu step was aborted by the parent process")
			clearTimeout(promiseTimeout)
			if (resolveTimeout) {
				resolveTimeout()
			}
		}
		abortController.signal.addEventListener("abort", abortHandler)

		try {
			const result = await Promise.race([
				this.clickElementAndWaitFor(
					actionButton,
					this.root.ownerDocument.body,
					() => this.root.ownerDocument.body.contains(actionsMenuElement) === false,
					waitAbortController
				),
				new Promise((resolve, reject) => {
					promiseTimeout = setTimeout(() => reject("Timeout closeActionsMenu"), 500)
				})
			])
			return result !== null
		} finally {
			waitAbortController.abort()
			clearTimeout(promiseTimeout)
			abortController.signal.removeEventListener("abort", abortHandler)
		}
	}

	/**
	 * Click unsend button and wait for the confirmation dialog.
	 *
	 * @param {HTMLSpanElement} unsendButton
	 * @param {AbortController} abortController
	 * @returns {Promise<HTMLButtonElement>|Promise<Error>}
	 */
	async openConfirmUnsendModal(unsendButton, abortController) {
		console.debug("Workflow step 3 : Clicking unsendButton and waiting for dialog to appear...")
		const doc = this.root.ownerDocument
		const before = new Set(doc.querySelectorAll("[role=dialog]"))
		if (!isAllowlisted(unsendButton, strings.matchesUnsendLabel)) {
			console.debug("Workflow step 3 : unsend control is not allowlisted")
			return null
		}
		const pending = findUnsendConfirm(doc, unsendButton)
		const pendingDialog = pending?.closest("[role=dialog]")
		if (pending && isConfirmModal(pendingDialog)) {
			console.debug("Workflow step 3 : confirm already open, finishing it")
			return pending
		}
		pressOwnControl(unsendButton)
		const immediate = findUnsendConfirm(doc, unsendButton)
		if (immediate) {
			return immediate
		}
		const appeared = [...doc.querySelectorAll("[role=dialog]")].filter(dialog => !before.has(dialog) && !dialog.closest("#idmu-root"))
		if (appeared.some(dialog => dialog.querySelector("button, [role=button]"))) {
			console.debug("Workflow step 3 : dialog has no Unsend confirm")
			return null
		}
		const waitAbortController = new AbortController()
		let promiseTimeout
		const abortHandler = () => {
			waitAbortController.abort("openConfirmUnsendModal step was aborted by the parent process")
			clearTimeout(promiseTimeout)
		}
		abortController.signal.addEventListener("abort", abortHandler)
		try {
			return await Promise.race([
				this.waitForElement(doc.body, () => findUnsendConfirm(doc, unsendButton), waitAbortController),
				new Promise((resolve, reject) => {
					promiseTimeout = setTimeout(() => reject("Timeout openConfirmUnsendModal"), 3000)
				}),
			])
		} catch (error) {
			console.debug(error)
			return findUnsendConfirm(doc, unsendButton)
		} finally {
			waitAbortController.abort()
			clearTimeout(promiseTimeout)
			abortController.signal.removeEventListener("abort", abortHandler)
		}
	}

	/**
	 * Click unsend confirm button in the modal dialog.
	 *
	 * @param {HTMLButtonElement} dialogButton
	 * @param {AbortController} abortController
	 * @returns {Promise}
	 */
	async confirmUnsend(dialogButton, abortController) {
		console.debug("Workflow final step : confirmUnsend", dialogButton)
		if (!isUnsendConfirm(dialogButton)) {
			throw new Error("Confirm control is not allowlisted")
		}
		const doc = this.root.ownerDocument
		const signal = abortController.signal
		const before = rowBody(this.root)
		// Closing the menu takes the hover button and its hidden label away. That is not an unsend,
		// so compare the message itself. A row that now shows another message was recycled after this one went.
		const cleared = () => {
			if (isRowCleared(this.root)) {
				return true
			}
			const now = rowBody(this.root)
			return now.text !== before.text || now.media.length !== before.media.length
		}
		// One press on this button. Do not open or confirm another dialog from here.
		pressOwnControl(dialogButton)
		for (let waited = 0; waited < CONFIRM_TIMEOUT_MS && !signal.aborted && !cleared(); waited += CONFIRM_POLL_MS) {
			await new Promise(resolve => setTimeout(resolve, CONFIRM_POLL_MS))
		}
		const done = cleared()
		await finishOpenDialogs(doc, signal)
		return done
	}

}

export default UIMessage
