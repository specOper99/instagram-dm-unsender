import { test } from "../../../test/setup.js"
import { createMessageElement, createMessagesWrapperElement } from "../../../test/fake-ui.js"
import { findMessagesWrapper, loadMoreMessages, getFirstVisibleMessage, getMessagesInnerContainer, isSentByCurrentUser, findScrollableChild, releaseStaleRowMarkers, threadTitle } from "./dom-lookup.js"

test("getFirstVisibleMessage", async t => {
	const messageElement = createMessageElement(t.context.document, "Test")
	t.context.mountElement.append(messageElement)
	t.is(await getFirstVisibleMessage(t.context.document.body, new AbortController(), t.context.window), undefined)
})

test("getFirstVisibleMessage visible", async t => {
	const messageElement = createMessageElement(t.context.document, "Test")
	t.context.mountElement.append(messageElement)
	messageElement.getBoundingClientRect = () => ({ y: 105, height: 50 })
	t.is(await getFirstVisibleMessage(t.context.document.body, new AbortController(), t.context.window), messageElement)
})

test("getFirstVisibleMessage ignore if already processed", async t => {
	const messageElement = createMessageElement(t.context.document, "Test", true, true)
	t.context.mountElement.append(messageElement)
	t.is(await getFirstVisibleMessage(t.context.document.body, new AbortController(), t.context.window), undefined)
})

test("getFirstVisibleMessage ignore if sent by someone else", async t => {
	const messageElement = createMessageElement(t.context.document, "Test", false, true)
	t.context.mountElement.append(messageElement)
	messageElement.getBoundingClientRect = () => ({ y: 105, height: 50 })
	t.is(await getFirstVisibleMessage(t.context.document.body, new AbortController(), t.context.window), undefined)
})

test("getFirstVisibleMessage tall message partially visible", async t => {
	// Tall message with top edge above viewport (negative y) but bottom edge still visible
	const messageElement = createMessageElement(t.context.document, "Long text")
	t.context.mountElement.append(messageElement)
	messageElement.getBoundingClientRect = () => ({ y: -200, height: 500 })
	// Bottom edge = -200 + 500 = 300, which is > 0 so it should be found
	t.is(await getFirstVisibleMessage(t.context.document.body, new AbortController(), t.context.window), messageElement)
})

test("getFirstVisibleMessage takes the newest row first", async t => {
	const older = createMessageElement(t.context.document, "Older")
	const newer = createMessageElement(t.context.document, "Newer")
	older.getBoundingClientRect = () => ({ y: 80, top: 80, height: 40 })
	newer.getBoundingClientRect = () => ({ y: 400, top: 400, height: 40 })
	t.context.mountElement.append(older, newer)
	t.is(await getFirstVisibleMessage(t.context.document.body, new AbortController(), t.context.window), newer)
})

test("getFirstVisibleMessage keeps DOM order in a column-reverse list", async t => {
	const root = t.context.document.createElement("div")
	root.style.flexDirection = "column-reverse"
	const newest = createMessageElement(t.context.document, "Newest")
	const older = createMessageElement(t.context.document, "Older")
	newest.getBoundingClientRect = () => ({ y: 400, top: 400, height: 40 })
	older.getBoundingClientRect = () => ({ y: 80, top: 80, height: 40 })
	root.append(newest, older)
	t.context.mountElement.append(root)
	t.is(await getFirstVisibleMessage(root, new AbortController(), t.context.window), newest)
})

test("getFirstVisibleMessage skips a row below the viewport", async t => {
	Object.defineProperty(t.context.window, "innerHeight", { configurable: true, value: 800 })
	const visible = createMessageElement(t.context.document, "Visible")
	const below = createMessageElement(t.context.document, "Below")
	visible.getBoundingClientRect = () => ({ y: 100, top: 100, height: 40 })
	below.getBoundingClientRect = () => ({ y: 1200, top: 1200, height: 40 })
	t.context.mountElement.append(visible, below)
	t.is(await getFirstVisibleMessage(t.context.document.body, new AbortController(), t.context.window), visible)
})

test("getFirstVisibleMessage skips fully offscreen message", async t => {
	// Message completely above viewport: bottom edge is negative
	const messageElement = createMessageElement(t.context.document, "Offscreen")
	t.context.mountElement.append(messageElement)
	messageElement.getBoundingClientRect = () => ({ y: -300, height: 50 })
	// Bottom edge = -300 + 50 = -250, which is < 0 so it should be skipped
	t.is(await getFirstVisibleMessage(t.context.document.body, new AbortController(), t.context.window), undefined)
})

test("findMessagesWrapper", t => {
	const messagesWrapperElement = createMessagesWrapperElement(t.context.document)
	t.context.mountElement.append(messagesWrapperElement)
	t.not(findMessagesWrapper(t.context.window), null)
})

test("findMessagesWrapper falls back to the composer column", t => {
	const doc = t.context.document
	const column = doc.createElement("div")
	const scroller = doc.createElement("div")
	scroller.style.overflowY = "auto"
	Object.defineProperty(scroller, "scrollHeight", { value: 800, configurable: true })
	Object.defineProperty(scroller, "clientHeight", { value: 400, configurable: true })
	const composer = doc.createElement("div")
	composer.setAttribute("contenteditable", "true")
	composer.setAttribute("role", "textbox")
	composer.setAttribute("aria-label", "Message Ada")
	column.append(scroller, composer)
	t.context.mountElement.append(column)
	scroller.getBoundingClientRect = () => ({ left: 400, right: 900, top: 80, bottom: 600, width: 500, height: 520, x: 400, y: 80 })
	composer.getBoundingClientRect = () => ({ left: 400, right: 900, top: 620, bottom: 680, width: 500, height: 60, x: 400, y: 620 })
	t.is(findMessagesWrapper(t.context.window), scroller)
})

test("threadTitle reads the conversation label and the heading above the composer", t => {
	t.is(threadTitle(t.context.window), "This chat")
	const labelled = t.context.document.createElement("div")
	labelled.setAttribute("aria-label", "Conversation with Nora")
	t.context.mountElement.append(labelled)
	t.is(threadTitle(t.context.window), "Nora")
	labelled.remove()
	const column = t.context.document.createElement("div")
	const heading = t.context.document.createElement("h2")
	heading.textContent = "Sam"
	const composer = t.context.document.createElement("div")
	composer.setAttribute("contenteditable", "true")
	composer.setAttribute("role", "textbox")
	composer.setAttribute("aria-label", "Message")
	column.append(heading, composer)
	t.context.mountElement.append(column)
	t.is(threadTitle(t.context.window), "Sam")
})

test("findMessagesWrapper returns null without conversation", t => {
	// No aria-label="Conversation..." element present
	t.is(findMessagesWrapper(t.context.window), null)
})

test("isSentByCurrentUser detects flex-end", t => {
	const element = t.context.document.createElement("div")
	element.innerHTML = `<div role="none" style="justify-content: flex-end"><span>Test</span></div>`
	t.context.mountElement.append(element)
	t.true(isSentByCurrentUser(element, t.context.window))
})

test("a flex-end bubble stays own beside a left bubble", t => {
	const element = t.context.document.createElement("div")
	element.innerHTML = `<div style="justify-content: flex-end"><span>Mine</span></div><div style="justify-content: flex-start"><span>Theirs</span></div>`
	t.context.mountElement.append(element)
	t.true(isSentByCurrentUser(element, t.context.window))
})

test("a stale signature releases a reaction marker", t => {
	const row = t.context.document.createElement("div")
	row.textContent = "Old"
	row.setAttribute("data-idmu-reaction-done", "")
	row.setAttribute("data-idmu-reaction-refused", "")
	row.setAttribute("data-idmu-sig", "Old|")
	row.textContent = "New"
	releaseStaleRowMarkers(row)
	t.false(row.hasAttribute("data-idmu-reaction-done"))
	t.false(row.hasAttribute("data-idmu-reaction-refused"))
})

test("a reaction marker without a signature stays put", t => {
	const row = t.context.document.createElement("div")
	row.textContent = "Hi"
	row.setAttribute("data-idmu-reaction-done", "")
	releaseStaleRowMarkers(row)
	t.true(row.hasAttribute("data-idmu-reaction-done"))
})

test("recycled row with a stale ignore marker is eligible again", async t => {
	const messageElement = createMessageElement(t.context.document, "Old")
	messageElement.setAttribute("data-idmu-ignore", "")
	messageElement.setAttribute("data-idmu-sig", "Old|")
	messageElement.querySelectorAll("span")[1].textContent = "New"
	messageElement.getBoundingClientRect = () => ({ y: 10, height: 40 })
	t.context.mountElement.append(messageElement)
	t.is(await getFirstVisibleMessage(t.context.document.body, new AbortController(), t.context.window), messageElement)
})

test("getMessagesInnerContainer skips a branch that contains the composer", t => {
	const root = t.context.document.createElement("div")
	const messages = t.context.document.createElement("div")
	for (let i = 0; i < 3; i++) {
		messages.appendChild(t.context.document.createElement("div"))
	}
	const composerWrap = t.context.document.createElement("div")
	const composer = t.context.document.createElement("div")
	composer.setAttribute("contenteditable", "true")
	composerWrap.append(composer)
	for (let i = 0; i < 6; i++) {
		composerWrap.appendChild(t.context.document.createElement("div"))
	}
	root.append(messages, composerWrap)
	t.context.mountElement.append(root)
	t.is(getMessagesInnerContainer(root), messages)
})

test("isSentByCurrentUser keeps an own bubble when the message list is flex-start", t => {
	const list = t.context.document.createElement("div")
	list.style.display = "flex"
	list.style.flexDirection = "column-reverse"
	list.style.alignItems = "flex-start"
	const row = t.context.document.createElement("div")
	row.innerHTML = `<div style="justify-content: flex-end"><span>Hello</span></div><span>Seen</span>`
	list.append(row)
	for (let i = 0; i < 14; i++) {
		const extra = t.context.document.createElement("div")
		extra.textContent = `Their ${i}`
		list.append(extra)
	}
	t.context.mountElement.append(list)
	t.true(isSentByCurrentUser(row, t.context.window))
})

test("isSentByCurrentUser rejects non-flex-end", t => {
	const element = t.context.document.createElement("div")
	element.innerHTML = `<div role="none"><span>Test</span></div>`
	t.context.mountElement.append(element)
	t.false(isSentByCurrentUser(element, t.context.window))
})

test("getMessagesInnerContainer finds deepest container with most children", t => {
	const root = t.context.document.createElement("div")
	// Nested structure: root > wrapper > innerContainer (has most children)
	const wrapper = t.context.document.createElement("div")
	const inner = t.context.document.createElement("div")
	for (let i = 0; i < 5; i++) {
		inner.appendChild(t.context.document.createElement("div"))
	}
	wrapper.appendChild(inner)
	root.appendChild(wrapper)
	t.context.mountElement.append(root)
	t.is(getMessagesInnerContainer(root), inner)
})

test("getMessagesInnerContainer returns root when no deeper container", t => {
	const root = t.context.document.createElement("div")
	t.context.mountElement.append(root)
	t.is(getMessagesInnerContainer(root), root)
})

test("findScrollableChild finds scrollable element", t => {
	const parent = t.context.document.createElement("div")
	const child = t.context.document.createElement("div")
	child.style.overflowY = "auto"
	Object.defineProperty(child, "scrollHeight", { value: 1000, configurable: true })
	Object.defineProperty(child, "clientHeight", { value: 500, configurable: true })
	parent.appendChild(child)
	t.context.mountElement.append(parent)
	t.is(findScrollableChild(parent, t.context.window), child)
})

test("findScrollableChild returns null when no scrollable", t => {
	const parent = t.context.document.createElement("div")
	const child = t.context.document.createElement("div")
	parent.appendChild(child)
	t.context.mountElement.append(parent)
	t.is(findScrollableChild(parent, t.context.window), null)
})

test("loadMoreMessages done", async t => {
	t.context.mountElement.append(createMessagesWrapperElement(t.context.document))
	const messagesWrapperElement = findMessagesWrapper(t.context.window)
	messagesWrapperElement.innerHTML += `<div role="progressbar"></div>` // FIXME subject to change
	const result = loadMoreMessages(messagesWrapperElement,  new AbortController())
	messagesWrapperElement.querySelector("[role=progressbar]").remove()
	t.is(await result, true)
})

test("loadMoreMessages not done", async t => {
	t.context.mountElement.append(createMessagesWrapperElement(t.context.document, 2, 3))
	const messagesWrapperElement = findMessagesWrapper(t.context.window)
	// Ensure there is content that extends beyond the viewport
	Object.defineProperty(messagesWrapperElement, "scrollHeight", { value: 2000, writable: true, configurable: true })
	Object.defineProperty(messagesWrapperElement, "clientHeight", { value: 500, writable: true, configurable: true })
	// Start from a non-zero scroll position (not at top)
	messagesWrapperElement._scrollTop = 500
	const result = loadMoreMessages(messagesWrapperElement, new AbortController())
	// Simulate: after scroll to 0, progressbar appears and is removed, but scrollTop stays non-zero
	messagesWrapperElement._scrollTop = 100
	t.is(await result, false)
})

test("loadMoreMessages short chat fits viewport", async t => {
	t.context.mountElement.append(createMessagesWrapperElement(t.context.document))
	const messagesWrapperElement = findMessagesWrapper(t.context.window)
	// Make scrollHeight equal to clientHeight (everything fits)
	Object.defineProperty(messagesWrapperElement, "scrollHeight", { value: 500, writable: true, configurable: true })
	Object.defineProperty(messagesWrapperElement, "clientHeight", { value: 500, writable: true, configurable: true })
	messagesWrapperElement._scrollTop = 0
	const result = await loadMoreMessages(messagesWrapperElement, new AbortController())
	t.is(result, true)
})
