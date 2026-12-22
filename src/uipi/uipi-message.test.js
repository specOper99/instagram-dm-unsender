import { test } from "../../test/setup.js"
import UIMessage from "../ui/default/ui-message.js"
import { createMessageElement } from "../../test/fake-ui.js"
import UIPIMessage, { FailedWorkflowException } from "./uipi-message.js"

test("UIPIMessage", t => {
	const messageElement = createMessageElement(t.context.document, "Test")
	const uiMessage = new UIMessage(messageElement)
	const uipiMessage = new UIPIMessage(uiMessage)
	t.is(uipiMessage.uiMessage, uiMessage)
})

test("UIMessage unsend", async t => {
	const messageElement = createMessageElement(t.context.document, "Test")
	const uiMessage = new UIMessage(messageElement)
	t.context.mountElement.append(uiMessage.root)
	const uipiMessage = new UIPIMessage(uiMessage)
	await t.notThrowsAsync(() => uipiMessage.unsend(new AbortController()))
	t.is(t.context.mountElement.contains(uiMessage.root), false)
})

test("UIMessage batch unsend", async t => {
	for(let i =0; i < 5; i++) {
		const messageElement = createMessageElement(t.context.document, "Test")
		const uiMessage = new UIMessage(messageElement)
		t.context.mountElement.append(uiMessage.root)
		const uipiMessage = new UIPIMessage(uiMessage)
		await t.notThrowsAsync(() => uipiMessage.unsend(new AbortController()))
		t.is(t.context.mountElement.contains(uiMessage.root), false)
	}
})

test("unchanged bubble after confirm is not counted unsent", async t => {
	const messageElement = createMessageElement(t.context.document, "Still here")
	const uiMessage = new UIMessage(messageElement)
	t.context.mountElement.append(uiMessage.root)
	const confirm = t.context.document.createElement("button")
	confirm.textContent = "Unsend"
	const dialog = t.context.document.createElement("div")
	dialog.setAttribute("role", "dialog")
	dialog.append(confirm)
	t.context.document.body.append(dialog)
	confirm.addEventListener("click", () => confirm.remove())
	uiMessage.showActionsMenuButton = () => Promise.resolve(confirm)
	uiMessage.openActionsMenu = () => Promise.resolve(confirm)
	uiMessage.openConfirmUnsendModal = () => Promise.resolve(confirm)
	const uipiMessage = new UIPIMessage(uiMessage)
	t.is(await uipiMessage.unsend(new AbortController()), "refused")
	t.false(messageElement.hasAttribute("data-idmu-unsent"))
	t.true(messageElement.isConnected)
})

test("UIPIMessage preserves the workflow error as the cause", async t => {
	const messageElement = createMessageElement(t.context.document, "Test")
	const uiMessage = new UIMessage(messageElement)
	const failure = new Error("Action button was not found")
	uiMessage.showActionsMenuButton = () => Promise.reject(failure)
	const uipiMessage = new UIPIMessage(uiMessage)

	const error = await t.throwsAsync(uipiMessage.unsend(new AbortController()))
	t.true(error instanceof FailedWorkflowException)
	t.is(error.name, "FailedWorkflowException")
	t.is(error.cause, failure)
})

test("the hover button going away is not proof of an unsend, and a slow unsend still counts", async t => {
	const { document } = t.context
	const messageElement = document.createElement("div")
	messageElement.innerHTML = `<div role="button" aria-haspopup="menu"><svg><title>See more options</title></svg></div><span>hello</span>`
	const dialog = document.createElement("div")
	dialog.setAttribute("role", "dialog")
	const confirm = document.createElement("button")
	confirm.textContent = "Unsend"
	dialog.append(confirm)
	document.body.append(messageElement, dialog)
	confirm.addEventListener("click", () => {
		dialog.remove()
		messageElement.querySelector("[role=button]").remove()
		let ticks = 0
		const later = () => ++ticks < 10 ? setTimeout(later, 0) : messageElement.remove()
		later()
	})
	const uiMessage = new UIMessage(messageElement)
	uiMessage.showActionsMenuButton = () => Promise.resolve(confirm)
	uiMessage.openActionsMenu = () => Promise.resolve(confirm)
	uiMessage.openConfirmUnsendModal = () => Promise.resolve(confirm)
	t.true(await new UIPIMessage(uiMessage).unsend(new AbortController()))
	t.false(messageElement.isConnected)
})
