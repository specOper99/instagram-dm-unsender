import { test } from "../../../test/setup.js"
import { hasOwnBubble, isEndValue, isStartValue, rowBody } from "./row-content.js"
import { rowMarkerSignature } from "./dom-lookup.js"

function row(document, html) {
	const element = document.createElement("div")
	element.innerHTML = html
	document.body.append(element)
	return element
}

test("both spellings of a computed flex edge are recognised", t => {
	for (const value of ["flex-end", "flow-end", "end", "safe flex-end"]) {
		t.true(isEndValue(value), value)
		t.false(isStartValue(value), value)
	}
	for (const value of ["flex-start", "flow-start", "start", "left"]) {
		t.true(isStartValue(value), value)
		t.false(isEndValue(value), value)
	}
	t.false(isEndValue("normal"))
	t.false(isEndValue("center"))
	t.false(isEndValue(undefined))
})

test("a computed flow-end bubble is yours", t => {
	const element = row(t.context.document, `<div id="line"><span>Mine</span></div>`)
	const view = { getComputedStyle: (el) => ({ justifyContent: el.id === "line" ? "flow-end" : "normal" }) }
	t.true(hasOwnBubble(element, view))
})

test("a reaction badge at the end edge does not make their message yours", t => {
	const element = row(t.context.document, `<div><span>Theirs</span></div><div style="justify-content: flex-end"><div role="button" aria-label="1 reaction, see who reacted">😂</div></div>`)
	t.false(hasOwnBubble(element, t.context.window))
})

test("an emoji, a photo, and a message with a badge are still yours", t => {
	const badge = `<div role="button" aria-label="1 reaction">😂</div>`
	for (const body of ["<span>❤️</span>", "<img src='a.jpg'>", `<span>hey</span>${badge}`, `<span>❤️</span>${badge}`]) {
		t.true(hasOwnBubble(row(t.context.document, `<div style="justify-content: flex-end">${body}</div>`), t.context.window), body)
	}
})

test("hover buttons, badges, and a new date separator do not change which message a row shows", t => {
	const element = row(t.context.document, "<div><span>hello</span></div>")
	const before = rowMarkerSignature(element)
	element.firstElementChild.insertAdjacentHTML("afterbegin", `<div role="button" aria-haspopup="menu"><svg><title>See more options</title></svg></div>`)
	element.insertAdjacentHTML("beforeend", `<div role="button" aria-label="1 reaction">😂</div>`)
	const heading = t.context.document.createElement("div")
	heading.textContent = "Oct 2, 2026"
	element.before(heading)
	t.is(rowMarkerSignature(element), before)
	t.is(rowBody(element).text, "hello")
	element.querySelector("span").textContent = "another"
	t.not(rowMarkerSignature(element), before)
})

test("their message stays theirs when its badge is an end-aligned image", t => {
	const element = row(t.context.document, `<div>Their message</div><div style="display: flex; justify-content: flex-end"><div role="button"><span><img alt="😂"></span><span>2</span></div></div>`)
	t.false(hasOwnBubble(element, t.context.window))
	element.querySelector("img").setAttribute("alt", "Photo")
	t.true(hasOwnBubble(element, t.context.window))
})

test("your emoji message is yours even when it is a button", t => {
	const element = row(t.context.document, "<div style='display: flex; justify-content: flex-end'><div role='button' style='font-size: 40px'>❤️</div></div>")
	t.true(hasOwnBubble(element, t.context.window))
	t.is(rowBody(element).text, "❤️")
})
