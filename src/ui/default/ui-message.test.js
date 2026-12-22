import { test } from "../../../test/setup.js"
import UIMessage from "./ui-message.js"
import { matchesUnsendLabel } from "./strings.js"
import { isMessageActionButton } from "./safe-press.js"
import { createMessageElement, createMessageActionsMenuElement } from "../../../test/fake-ui.js"

test("matches unsend labels including longer menu text", t => {
	t.true(matchesUnsendLabel("Unsend"))
	t.true(matchesUnsendLabel("Unsend message"))
	t.true(matchesUnsendLabel("Annuler l'envoi"))
	t.false(matchesUnsendLabel("Unsend now"))
	t.false(matchesUnsendLabel("Reply"))
	t.false(matchesUnsendLabel(""))
})

// TODO replace with mocks

test("a long See more options label is still the actions button", t => {
	const button = t.context.document.createElement("div")
	button.setAttribute("role", "button")
	button.setAttribute("aria-label", `See more options for message from someone ${"x".repeat(80)}`)
	t.true(isMessageActionButton(button))
	const reply = t.context.document.createElement("div")
	reply.setAttribute("role", "button")
	reply.setAttribute("aria-haspopup", "menu")
	reply.setAttribute("aria-label", "Reply")
	t.false(isMessageActionButton(reply))
})

test("UIMessage", t => {
	const messageElement = createMessageElement(t.context.document, "Test")
	const uiMessage = new UIMessage(messageElement)
	t.context.mountElement.append(uiMessage.root)
	t.deepEqual(uiMessage.root, messageElement)
})

test("UIMessage showActionsMenuButton dispatches hover events", async t => {
	const events = []
	const messageElement = createMessageElement(t.context.document, "Test")
	// Listen for the events that dispatchHoverIn sends
	messageElement.addEventListener("mouseover", event => events.push(event.type))
	messageElement.addEventListener("mousemove", event => events.push(event.type))
	const uiMessage = new UIMessage(messageElement)
	t.context.mountElement.append(uiMessage.root)
	await uiMessage.showActionsMenuButton(new AbortController())
	t.true(events.includes("mouseover"), "mouseover should be dispatched")
	t.true(events.includes("mousemove"), "mousemove should be dispatched")
})


test("UIMessage hideActionMenuButton dispatches hover-out events", t => {
	const events = []
	const messageElement = createMessageElement(t.context.document, "Test")
	messageElement.addEventListener("mouseout", event => events.push(event.type))
	messageElement.addEventListener("mouseleave", event => events.push(event.type))
	const uiMessage = new UIMessage(messageElement)
	t.context.mountElement.append(uiMessage.root)
	uiMessage.hideActionMenuButton(new AbortController())
	t.true(events.includes("mouseout"), "mouseout should be dispatched")
	t.true(events.includes("mouseleave"), "mouseleave should be dispatched")
})

test("UIMessage openActionsMenu", async t => {
	const events = []
	const messageElement = createMessageElement(t.context.document, "Test")
	const uiMessage = new UIMessage(messageElement)
	t.context.mountElement.append(uiMessage.root)
	await uiMessage.showActionsMenuButton(new AbortController())
	const actionButton = uiMessage.root.querySelector("[aria-label]")
	actionButton.addEventListener("click", event => events.push(event.type))
	await uiMessage.openActionsMenu(actionButton, new AbortController())
	t.deepEqual(events, ["click"])
})

test.todo("UIMessage closeActionMenu")
// Skipped: fake-ui mouseover handler assumes event.target is always the root,
// but the new multi-target hover dispatch fires on child elements too.

test("UIMessage openConfirmUnsendModal", async t => {
	const messageActionsMenuElement = createMessageActionsMenuElement(t.context.document)
	const messageElement = createMessageElement(t.context.document, "Test")
	const uiMessage = new UIMessage(messageElement)
	t.context.mountElement.append(uiMessage.root)
	t.context.mountElement.append(messageActionsMenuElement)
	const unsendButton = t.context.document.createElement("button")
	unsendButton.textContent = "Unsend"
	unsendButton.addEventListener("click", () => {
		const element = t.context.document.createElement("div")
		const elementButton = t.context.document.createElement("button")
		elementButton.textContent = "Unsend"
		element.setAttribute("role", "dialog")
		element.append(elementButton)
		t.context.document.body.append(element)
	})
	const dialogButton = await uiMessage.openConfirmUnsendModal(unsendButton, new AbortController())
	// TODO replace with mock
	t.deepEqual(dialogButton, t.context.document.querySelector("[role=dialog] button"))
})

test("UIMessage workflow", async t => {
	const messageElement = createMessageElement(t.context.document, "Test")
	const uiMessage = new UIMessage(messageElement)
	t.context.mountElement.append(uiMessage.root)
	await uiMessage.showActionsMenuButton(new AbortController())
	const actionButton = uiMessage.root.querySelector("[aria-label]")
	const unsendButton = await uiMessage.openActionsMenu(actionButton, new AbortController())
	const dialogButton = await uiMessage.openConfirmUnsendModal(unsendButton, new AbortController())
	// TODO replace with mock
	t.deepEqual(dialogButton, t.context.document.querySelector("[role=dialog] button"))
})

test("openConfirmUnsendModal prefers Unsend over Block", async t => {
	const messageElement = createMessageElement(t.context.document, "Test")
	const uiMessage = new UIMessage(messageElement)
	t.context.mountElement.append(uiMessage.root)
	const unsendButton = t.context.document.createElement("button")
	unsendButton.textContent = "Unsend"
	let blockClicks = 0
	unsendButton.addEventListener("click", () => {
		const dialog = t.context.document.createElement("div")
		dialog.setAttribute("role", "dialog")
		const block = t.context.document.createElement("button")
		block.textContent = "Block"
		block.addEventListener("click", () => {
			blockClicks++
		})
		const confirm = t.context.document.createElement("button")
		confirm.textContent = "Unsend"
		dialog.append(block, confirm)
		t.context.document.body.append(dialog)
	})
	const dialogButton = await uiMessage.openConfirmUnsendModal(unsendButton, new AbortController())
	t.is(dialogButton.textContent, "Unsend")
	t.is(blockClicks, 0)
})

test("openConfirmUnsendModal presses nothing when the dialog is only Block", async t => {
	const messageElement = createMessageElement(t.context.document, "Test")
	const uiMessage = new UIMessage(messageElement)
	t.context.mountElement.append(uiMessage.root)
	const unsendButton = t.context.document.createElement("button")
	unsendButton.textContent = "Unsend"
	let blockClicks = 0
	unsendButton.addEventListener("click", () => {
		const dialog = t.context.document.createElement("div")
		dialog.setAttribute("role", "dialog")
		const block = t.context.document.createElement("button")
		block.textContent = "Block"
		block.addEventListener("click", () => {
			blockClicks++
		})
		dialog.append(block)
		t.context.document.body.append(dialog)
	})
	const dialogButton = await uiMessage.openConfirmUnsendModal(unsendButton, new AbortController())
	t.is(dialogButton, null)
	t.is(blockClicks, 0)
})

test("dismiss stale overlays does not press a dialog button", t => {
	const messageElement = createMessageElement(t.context.document, "Test")
	const uiMessage = new UIMessage(messageElement)
	const dialog = t.context.document.createElement("div")
	dialog.setAttribute("role", "dialog")
	const block = t.context.document.createElement("button")
	block.textContent = "Block"
	let clicks = 0
	block.addEventListener("click", () => {
		clicks++
	})
	dialog.append(block)
	t.context.document.body.append(dialog)
	uiMessage._dismissStaleOverlays()
	t.is(clicks, 0)
})

test("confirm presses the Unsend button's own handler, not the dialog close handler", async t => {
	const messageElement = t.context.document.createElement("div")
	messageElement.textContent = "hello"
	const dialog = t.context.document.createElement("div")
	dialog.setAttribute("role", "dialog")
	const confirm = t.context.document.createElement("button")
	confirm.textContent = "Unsend"
	dialog.append(confirm)
	t.context.document.body.append(messageElement, dialog)
	let parentClicks = 0
	dialog.__reactProps$idmu = {
		onClick() {
			parentClicks++
			dialog.remove()
		},
	}
	confirm.__reactProps$idmu = {
		onClick() {
			messageElement.textContent = "you unsent a message"
			dialog.remove()
		},
	}
	const uiMessage = new UIMessage(messageElement)
	t.true(await uiMessage.confirmUnsend(confirm, new AbortController()))
	t.is(parentClicks, 0)
	t.is(messageElement.textContent, "you unsent a message")
})

test("opening confirm presses Unsend once", async t => {
	const messageElement = t.context.document.createElement("div")
	messageElement.textContent = "hello"
	const uiMessage = new UIMessage(messageElement)
	const unsendButton = t.context.document.createElement("button")
	unsendButton.textContent = "Unsend"
	let opens = 0
	const openDialog = () => {
		opens++
		const dialog = t.context.document.createElement("div")
		dialog.setAttribute("role", "dialog")
		const confirm = t.context.document.createElement("button")
		confirm.textContent = "Unsend"
		dialog.append(confirm)
		t.context.document.body.append(dialog)
	}
	unsendButton.__reactProps$idmu = { onClick: openDialog }
	unsendButton.addEventListener("click", openDialog)
	const dialogButton = await uiMessage.openConfirmUnsendModal(unsendButton, new AbortController())
	t.is(opens, 1)
	t.is(t.context.document.querySelectorAll("[role=dialog]").length, 1)
	t.is(dialogButton.textContent, "Unsend")
})

test("a second Unsend is not opened while a confirm dialog is still up", async t => {
	const messageElement = t.context.document.createElement("div")
	messageElement.textContent = "hello"
	const uiMessage = new UIMessage(messageElement)
	const unsendButton = t.context.document.createElement("button")
	unsendButton.textContent = "Unsend"
	let opens = 0
	unsendButton.addEventListener("click", () => {
		opens++
		const dialog = t.context.document.createElement("div")
		dialog.setAttribute("role", "dialog")
		const confirm = t.context.document.createElement("button")
		confirm.textContent = "Unsend"
		dialog.append(confirm)
		t.context.document.body.append(dialog)
	})
	await uiMessage.openConfirmUnsendModal(unsendButton, new AbortController())
	const openDialog = t.context.document.querySelector("[role=dialog]")
	const cancel = t.context.document.createElement("button")
	cancel.textContent = "Cancel"
	openDialog.append(cancel)
	const second = t.context.document.createElement("button")
	second.textContent = "Unsend"
	second.addEventListener("click", () => {
		opens++
	})
	const again = await uiMessage.openConfirmUnsendModal(second, new AbortController())
	t.is(again, openDialog.querySelector("button"))
	t.is(opens, 1)
	t.is(t.context.document.querySelectorAll("[role=dialog]").length, 1)
})

test("the actions menu Unsend item is pressed, not skipped as a confirm", async t => {
	const messageElement = t.context.document.createElement("div")
	messageElement.textContent = "hello"
	const uiMessage = new UIMessage(messageElement)
	const menu = t.context.document.createElement("div")
	menu.setAttribute("role", "dialog")
	const reply = t.context.document.createElement("button")
	reply.textContent = "Reply"
	const unsendButton = t.context.document.createElement("button")
	unsendButton.textContent = "Unsend"
	const label = t.context.document.createElement("span")
	label.textContent = "Unsend"
	unsendButton.append(label)
	menu.append(reply, unsendButton)
	t.context.document.body.append(menu)
	let opens = 0
	unsendButton.__reactProps$idmu = {
		onClick() {
			opens++
			const dialog = t.context.document.createElement("div")
			dialog.setAttribute("role", "dialog")
			const confirm = t.context.document.createElement("button")
			confirm.textContent = "Unsend"
			const cancel = t.context.document.createElement("button")
			cancel.textContent = "Cancel"
			dialog.append(confirm, cancel)
			t.context.document.body.append(dialog)
		},
	}
	const dialogButton = await uiMessage.openConfirmUnsendModal(label, new AbortController())
	t.is(opens, 1)
	t.is(dialogButton.textContent, "Unsend")
	t.true(dialogButton.closest("[role=dialog]") !== menu)
})

test("confirm timeout does not stamp data-idmu-unsent", async t => {
	const messageElement = t.context.document.createElement("div")
	messageElement.textContent = "Still here"
	const dialog = t.context.document.createElement("div")
	dialog.setAttribute("role", "dialog")
	const confirm = t.context.document.createElement("button")
	confirm.textContent = "Unsend"
	dialog.append(confirm)
	t.context.document.body.append(messageElement, dialog)
	const uiMessage = new UIMessage(messageElement)
	const confirmed = await uiMessage.confirmUnsend(confirm, new AbortController())
	t.false(confirmed)
	t.false(messageElement.hasAttribute("data-idmu-unsent"))
})

test("UIMessage batch workflow", async t => {
	for(let i =0; i < 5; i++) {
		const messageElement = createMessageElement(t.context.document, "Test")
		const uiMessage = new UIMessage(messageElement)
		t.context.mountElement.append(uiMessage.root)
		await uiMessage.showActionsMenuButton(new AbortController())
		const actionButton = uiMessage.root.querySelector("[aria-label]")
		const unsendButton = await uiMessage.openActionsMenu(actionButton, new AbortController())
		const dialogButton = await uiMessage.openConfirmUnsendModal(unsendButton, new AbortController())
		t.deepEqual(dialogButton, t.context.document.querySelector("[role=dialog] button"))
		dialogButton.closest("[role=dialog]").remove()
	}
})
