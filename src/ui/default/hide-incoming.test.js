import { test } from "../../../test/setup.js"
import { getFirstVisibleMessage } from "./dom-lookup.js"
import { hideIncomingMessages, isHideIncomingEnabled, revealIncomingRow, setHideIncomingEnabled, settleHiddenIncoming, showHiddenIncoming } from "./hide-incoming.js"

function messageRow(document, align, text) {
	const row = document.createElement("div")
	row.style.justifyContent = align
	row.innerHTML = `<div role="none">${text}</div>`
	row.getBoundingClientRect = () => ({ y: 20, height: 40, width: 280, top: 20, bottom: 60, left: 0, right: 280, x: 0 })
	return row
}

test("hideIncomingMessages collapses their rows and leaves yours", t => {
	const root = t.context.document.createElement("div")
	const incoming = messageRow(t.context.document, "flex-start", "theirs")
	const outgoing = messageRow(t.context.document, "flex-end", "mine")
	const unknown = messageRow(t.context.document, "normal", "unclear")
	root.append(incoming, outgoing, unknown)
	t.context.mountElement.append(root)
	t.is(hideIncomingMessages(root, t.context.window), 1)
	t.is(incoming.style.display, "none")
	t.is(outgoing.style.display, "")
	t.is(unknown.style.display, "")
	t.is(getFirstVisibleMessage(root, new AbortController(), t.context.window), outgoing)
})

test("hideIncomingMessages still collapses a row that has your reaction", t => {
	const root = t.context.document.createElement("div")
	const incoming = messageRow(t.context.document, "flex-start", "theirs")
	const chip = t.context.document.createElement("div")
	chip.setAttribute("role", "button")
	chip.setAttribute("aria-label", "Remove ❤️ reaction")
	chip.textContent = "❤️"
	incoming.append(chip)
	const mine = messageRow(t.context.document, "flex-end", "mine")
	root.append(incoming, mine)
	t.context.mountElement.append(root)
	t.is(hideIncomingMessages(root, t.context.window), 1)
	t.is(incoming.style.display, "none")
	const hideAgain = revealIncomingRow(incoming)
	t.is(incoming.style.display, "")
	t.true(incoming.hasAttribute("data-idmu-hidden-incoming"))
	hideAgain()
	t.is(incoming.style.display, "none")
})

test("hideIncomingMessages collapses a shared post and a deleted share", t => {
	const root = t.context.document.createElement("div")
	const share = t.context.document.createElement("div")
	share.innerHTML = `<img alt="dr_ahmedalhadad's profile picture"><div>مواطن سعودي</div>`
	const deleted = t.context.document.createElement("div")
	deleted.textContent = "Message unavailable This content may have been deleted by its owner or hidden by their privacy settings."
	const mine = messageRow(t.context.document, "flex-end", "mine")
	root.append(share, deleted, mine)
	t.context.mountElement.append(root)
	t.is(hideIncomingMessages(root, t.context.window), 2)
	t.is(share.style.display, "none")
	t.is(deleted.style.display, "none")
	t.is(mine.style.display, "")
})

test("hideIncomingMessages collapses the share row, not the pieces inside the card", t => {
	const root = t.context.document.createElement("div")
	const share = t.context.document.createElement("div")
	const card = t.context.document.createElement("div")
	card.innerHTML = `<img alt="k4oo4's profile picture"><div></div><div></div><div></div><div></div>`
	share.append(card)
	const other = messageRow(t.context.document, "flex-start", "second")
	root.append(share, other)
	t.context.mountElement.append(root)
	t.is(hideIncomingMessages(root, t.context.window), 2)
	t.is(share.style.display, "none")
	t.is(card.style.display, "")
	t.is(other.style.display, "none")
})

test("hideIncomingMessages collapses a left bubble", t => {
	const root = t.context.document.createElement("div")
	const incoming = messageRow(t.context.document, "normal", "theirs")
	const bubble = incoming.querySelector("div")
	incoming.getBoundingClientRect = () => ({ x: 0, y: 20, width: 400, height: 48, top: 20, bottom: 68, left: 0, right: 400 })
	bubble.getBoundingClientRect = () => ({ x: 48, y: 24, width: 120, height: 32, top: 24, bottom: 56, left: 48, right: 168 })
	root.append(incoming)
	t.context.mountElement.append(root)
	t.is(hideIncomingMessages(root, t.context.window), 1)
	t.is(incoming.style.display, "none")
})

test("showHiddenIncoming restores their rows", t => {
	const root = t.context.document.createElement("div")
	const incoming = messageRow(t.context.document, "flex-start", "theirs")
	root.append(incoming)
	t.context.mountElement.append(root)
	hideIncomingMessages(root, t.context.window)
	showHiddenIncoming(t.context.window)
	t.is(incoming.style.display, "")
	t.false(incoming.hasAttribute("data-idmu-hidden-incoming"))
})

test("hide incoming preference is off until checked", t => {
	t.false(isHideIncomingEnabled(t.context.window))
	setHideIncomingEnabled(t.context.window, true)
	t.true(isHideIncomingEnabled(t.context.window))
	setHideIncomingEnabled(t.context.window, false)
	t.false(isHideIncomingEnabled(t.context.window))
})

test("settleHiddenIncoming keeps their rows hidden while the switch stays on", t => {
	const root = t.context.document.createElement("div")
	const incoming = messageRow(t.context.document, "flex-start", "theirs")
	root.append(incoming)
	t.context.mountElement.append(root)
	hideIncomingMessages(root, t.context.window)
	setHideIncomingEnabled(t.context.window, true)
	settleHiddenIncoming(t.context.window)
	t.is(incoming.style.display, "none")
	setHideIncomingEnabled(t.context.window, false)
	t.is(incoming.style.display, "")
})
