import { test } from "../../../test/setup.js"
import { showHiddenIncoming } from "./hide-incoming.js"
import { advanceOlder, clickScrollToNewest, collapseUnavailableCards, createHistoryCursor, releaseOlder, restoreCollapsedUnavailable, scrollHeldOlder, scrollOnePageOlder, scrollToNewest } from "./page-scroll.js"

function scroller(document, flexDirection, clampAtZero) {
	const root = document.createElement("div")
	root.style.overflowY = "auto"
	if (flexDirection) {
		root.style.flexDirection = flexDirection
	}
	Object.defineProperty(root, "scrollHeight", { value: 2000, configurable: true })
	Object.defineProperty(root, "clientHeight", { value: 500, configurable: true })
	let top = 0
	Object.defineProperty(root, "scrollTop", {
		get() {
			return top
		},
		set(value) {
			top = clampAtZero ? Math.max(0, value) : value
		},
	})
	return root
}

test("scrollOnePageOlder walks a normal list toward the top", t => {
	const root = scroller(t.context.document)
	scrollToNewest(root, t.context.window)
	t.is(root.scrollTop, 1500)
	t.true(scrollOnePageOlder(root, t.context.window))
	t.true(root.scrollTop < 1500)
	t.true(root.scrollTop >= 0)
	root.scrollTop = 0
	t.false(scrollOnePageOlder(root, t.context.window))
})

test("scrollOnePageOlder reports a clamped scroll", t => {
	const root = scroller(t.context.document, "column-reverse", true)
	scrollToNewest(root, t.context.window)
	t.false(scrollOnePageOlder(root, t.context.window))
})

test("releaseOlder does not jump a far list onto the oldest edge", async t => {
	const root = t.context.document.createElement("div")
	root.style.flexDirection = "column-reverse"
	Object.defineProperty(root, "scrollHeight", { value: 8000, configurable: true })
	Object.defineProperty(root, "clientHeight", { value: 500, configurable: true })
	let top = 0
	Object.defineProperty(root, "scrollTop", {
		get() {
			return top
		},
		set(value) {
			if (Math.abs(value - (-7500)) <= 5) {
				top = value
			}
		},
	})
	const result = await releaseOlder(root, t.context.window, new AbortController().signal)
	t.false(result.grew)
	t.is(root.scrollTop, 0)
})

test("a scroll the list ignores does not jump to the oldest edge", t => {
	const root = t.context.document.createElement("div")
	root.style.flexDirection = "column-reverse"
	Object.defineProperty(root, "scrollHeight", { value: 2000, configurable: true })
	Object.defineProperty(root, "clientHeight", { value: 500, configurable: true })
	let top = 0
	Object.defineProperty(root, "scrollTop", {
		get() {
			return top
		},
		set(value) {
			if (Math.abs(value - (-1500)) <= 5) {
				top = value
			}
		},
	})
	t.false(scrollOnePageOlder(root, t.context.window))
	t.is(root.scrollTop, 0)
})

test("two unchanged history attempts stop the cursor", t => {
	const cursor = createHistoryCursor()
	t.is(cursor.note({ noMore: false }), "continue")
	t.is(cursor.note({ noMore: false }), "stalled")
	const ended = createHistoryCursor()
	t.is(ended.note({ noMore: true }), "done")
	const moved = createHistoryCursor()
	t.is(moved.note({ stampChanged: false }), "continue")
	t.is(moved.note({ scrollMoved: true }), "continue")
	t.is(moved.note({ noMore: false }), "continue")
})

test("clickScrollToNewest ignores a control outside the thread", t => {
	const root = t.context.document.createElement("div")
	const outside = t.context.document.createElement("button")
	outside.setAttribute("aria-label", "Scroll to latest")
	let clicks = 0
	outside.addEventListener("click", () => {
		clicks++
	})
	t.context.document.body.append(root, outside)
	t.false(clickScrollToNewest(root))
	t.is(clicks, 0)
})

test("a deleted share card is collapsed and stays down while other hidden rows come back", t => {
	const root = t.context.document.createElement("div")
	const card = t.context.document.createElement("div")
	card.textContent = "Message unavailable This content may have been deleted by its owner or hidden by their privacy settings."
	const keep = t.context.document.createElement("div")
	keep.textContent = "مواطن سعودي اسمه جامع فلاح المطيري"
	const hidden = t.context.document.createElement("div")
	hidden.textContent = "their line"
	hidden.setAttribute("data-idmu-hidden-incoming", "")
	hidden.style.setProperty("display", "none", "important")
	root.append(card, keep, hidden)
	t.context.document.body.append(root)
	t.is(collapseUnavailableCards(root), 1)
	t.is(card.style.display, "none")
	t.is(keep.style.display, "")
	showHiddenIncoming(t.context.window)
	t.is(card.style.display, "none")
	t.is(hidden.style.display, "")
	restoreCollapsedUnavailable(t.context.window)
	t.is(card.style.display, "")
})

test("a scroll that snaps back to the newest edge is not progress", t => {
	const root = scroller(t.context.document)
	t.true(scrollHeldOlder(root, t.context.window, 1500))
	root.scrollTop = 1500
	t.false(scrollHeldOlder(root, t.context.window, 400))
})

test("advanceOlder collapses a short unavailable row and still walks older", async t => {
	const root = scroller(t.context.document)
	scrollToNewest(root, t.context.window)
	const start = root.scrollTop
	const notice = t.context.document.createElement("span")
	notice.textContent = "Message not available"
	root.append(notice)
	t.is(await advanceOlder(root, t.context.window, new AbortController().signal), "scrolled")
	t.is(notice.style.display, "none")
	t.true(root.scrollTop < start)
})

test("scrollOnePageOlder nudges a short virtual list and stays off the edge", t => {
	const root = scroller(t.context.document, "column-reverse")
	Object.defineProperty(root, "scrollHeight", { value: 600, configurable: true })
	Object.defineProperty(root, "clientHeight", { value: 500, configurable: true })
	t.true(scrollOnePageOlder(root, t.context.window))
	t.true(root.scrollTop < 0)
	t.true(root.scrollTop > -100)
})

test("an inner column-reverse list scrolls toward older messages", t => {
	const root = scroller(t.context.document)
	const inner = t.context.document.createElement("div")
	inner.style.flexDirection = "column-reverse"
	inner.append(t.context.document.createElement("div"), t.context.document.createElement("div"))
	root.append(inner)
	t.true(scrollOnePageOlder(root, t.context.window))
	t.true(root.scrollTop < 0)
	t.true(root.scrollTop > -1500)
})

test("scrollOnePageOlder walks a reversed list toward older messages", t => {
	const root = scroller(t.context.document, "column-reverse")
	scrollToNewest(root, t.context.window)
	t.is(root.scrollTop, 0)
	t.true(scrollOnePageOlder(root, t.context.window))
	t.true(root.scrollTop < 0)
	root.scrollTop = -1500
	t.false(scrollOnePageOlder(root, t.context.window))
})
