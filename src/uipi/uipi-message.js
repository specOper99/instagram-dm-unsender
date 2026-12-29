/** @module uipi-message API for UIMessage */

/* eslint-disable-next-line no-unused-vars */
import UIMessage from "../ui/default/ui-message.js"
import { isRowCleared, stampRowMarker } from "../ui/default/dom-lookup.js"

class FailedWorkflowException extends Error {

	constructor(message, cause) {
		super(message)
		this.name = "FailedWorkflowException"
		this.cause = cause
	}

}

class UIPIMessage {

	/**
	 * @param {UIMessage} uiMessage
	 */
	constructor(uiMessage) {
		this._uiMessage = uiMessage
	}

	/**
	 * @param {AbortController} abortController
	 * @returns {Promise<boolean|"refused">}
	 */
	async unsend(abortController) {
		console.debug("UIPIMessage unsend")
		let actionButton
		let unsendButton
		try {
			actionButton = await this.uiMessage.showActionsMenuButton(abortController)
			if (!actionButton) {
				return false
			}
			unsendButton = await this.uiMessage.openActionsMenu(actionButton, abortController)
			console.debug("unsendButton", unsendButton)
			if (!unsendButton) {
				return false
			}
			const dialogButton = await this.uiMessage.openConfirmUnsendModal(unsendButton, abortController)
			if (!dialogButton) {
				return false
			}
			if (abortController.signal.aborted) {
				// Stopped or skipped while the dialog opened. Close it, do not confirm it.
				throw new Error("Aborted before the confirm")
			}
			const confirmed = await this.uiMessage.confirmUnsend(dialogButton, abortController)
			if (!confirmed) {
				return "refused"
			}
			if (isRowCleared(this.uiMessage.root)) {
				this.uiMessage.root.setAttribute("data-idmu-unsent", "")
				stampRowMarker(this.uiMessage.root)
			} else {
				// The row already shows another message, which still has to be handled.
				this.uiMessage.root.removeAttribute("data-idmu-ignore")
			}
			return true
		} catch(ex) {
			if (!abortController.signal.aborted) {
				console.error(ex)
			}
			this.uiMessage.root.setAttribute("data-idmu-ignore", "")
			stampRowMarker(this.uiMessage.root)
			// Dismiss any open overlay so the next message starts clean
			try {
				const doc = this.uiMessage.root.ownerDocument
				doc.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
				await new Promise(resolve => setTimeout(resolve, 200))
				// If dialog is still open, press Escape again
				if (doc.querySelector("[role=dialog]")) {
					doc.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
					await new Promise(resolve => setTimeout(resolve, 200))
				}
			} catch (error) {
				console.error(error)
			}
			throw new FailedWorkflowException("Failed to execute workflow for this message", ex)
		}
	}

	/**
	 * @type {UIMessage}
	 */
	get uiMessage() {
		return this._uiMessage
	}

}
export { FailedWorkflowException }
export default UIPIMessage
