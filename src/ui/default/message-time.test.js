import { test } from "../../../test/setup.js"
import { messageTime, parseDateHeading, sentBefore } from "./message-time.js"

const NOW = new Date(2026, 10, 3, 15, 0, 0)

test("parseDateHeading reads separators and ignores sentences", t => {
	t.is(parseDateHeading("Today", NOW).getDate(), 3)
	t.is(parseDateHeading("Yesterday", NOW).getDate(), 2)
	t.is(parseDateHeading("Mon", NOW).getDate(), 2)
	t.is(parseDateHeading("Oct 2, 2026", NOW).getMonth(), 9)
	t.is(parseDateHeading("Oct 2, 2026", NOW).getDate(), 2)
	t.is(parseDateHeading("see you Oct 2", NOW), null)
	t.is(parseDateHeading("February 31, 2026", NOW), null)
})

test("a month with no year rolls back when it is still ahead", t => {
	const early = new Date(2026, 0, 2, 12, 0, 0)
	const parsed = parseDateHeading("Dec 2", early)
	t.is(parsed.getFullYear(), 2025)
	t.is(parsed.getMonth(), 11)
	t.is(parseDateHeading("Dec 2, 2026", early).getFullYear(), 2026)
})

test("messageTime uses a time element and a previous date separator", t => {
	const list = t.context.document.createElement("div")
	const heading = t.context.document.createElement("div")
	heading.textContent = "Oct 2, 2026"
	const row = t.context.document.createElement("div")
	row.textContent = "see you Oct 9"
	const clock = t.context.document.createElement("time")
	clock.textContent = "2:41 PM"
	row.append(clock)
	list.append(heading, row)
	const parsed = messageTime(row, NOW)
	t.is(parsed.getFullYear(), 2026)
	t.is(parsed.getMonth(), 9)
	t.is(parsed.getDate(), 2)
	t.is(parsed.getHours(), 14)
	t.is(parsed.getMinutes(), 41)
})

test("messageTime prefers datetime and returns null when nothing is dated", t => {
	const row = t.context.document.createElement("div")
	row.textContent = "hello Oct 2"
	t.is(messageTime(row, NOW), null)
	const timed = t.context.document.createElement("time")
	timed.setAttribute("datetime", "2019-05-04T01:02:03.000Z")
	row.append(timed)
	t.is(messageTime(row, NOW).toISOString(), "2019-05-04T01:02:03.000Z")
})

function datedList(document, texts) {
	const list = document.createElement("div")
	list.append(...texts.map(text => {
		const row = document.createElement("div")
		row.textContent = text
		return row
	}))
	document.body.append(list)
	return list
}

test("separators with a clock are read", t => {
	const yesterday = parseDateHeading("Yesterday 3:05 PM", NOW)
	t.is(yesterday.getDate(), 2)
	t.is(yesterday.getHours(), 15)
	const full = parseDateHeading("Oct 2, 2026, 3:05 PM", NOW)
	t.is(full.getMonth(), 9)
	t.is(full.getDate(), 2)
	t.is(full.getMinutes(), 5)
	t.is(parseDateHeading("see you Oct 2 3:05 PM", NOW), null)
})

test("a separator that cannot be read does not date the row by an older one", t => {
	const list = datedList(t.context.document, ["Oct 2, 2026", "old", "3 nov. 2026 15:05", "new"])
	t.is(messageTime(list.children[1], NOW).getDate(), 2)
	t.is(messageTime(list.children[3], NOW), null)
})

test("a clock-only separator is today, not the day before it", t => {
	const list = datedList(t.context.document, ["Oct 2, 2026", "old", "3:05 PM", "new"])
	t.is(messageTime(list.children[3], NOW).getMonth(), 10)
	t.is(messageTime(list.children[3], NOW).getDate(), 3)
})

test("a column-reverse list has its separator after the row", t => {
	const list = datedList(t.context.document, ["new", "Oct 20, 2026", "old", "Oct 2, 2026"])
	list.style.flexDirection = "column-reverse"
	t.is(messageTime(list.children[0], NOW).getDate(), 20)
	t.is(messageTime(list.children[2], NOW).getDate(), 2)
	t.is(sentBefore(list.children[2], NOW).getDate(), 20)
})
