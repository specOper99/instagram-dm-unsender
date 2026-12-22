import { test } from "../../../test/setup.js"
import { awaitsDate, decideUnsend, isRangeReversed, presetRange, readDateRange, readKeepNewest, readOlderThanValue, writeDateRange, writeKeepNewest, writeMessageFilters, writeOlderThan } from "./run-filters.js"

const NOW = new Date(2026, 10, 3, 15, 0, 0)

/**
 * @param {Document} document
 * @param {string} iso
 * @returns {HTMLDivElement}
 */
function datedRow(document, iso) {
	const row = document.createElement("div")
	const time = document.createElement("time")
	time.setAttribute("datetime", iso)
	row.append(time)
	return row
}

test("keep and date prefs persist", t => {
	t.is(readKeepNewest(t.context.window), 0)
	writeKeepNewest(t.context.window, 4)
	t.is(readKeepNewest(t.context.window), 4)
	writeKeepNewest(t.context.window, -2)
	t.is(readKeepNewest(t.context.window), 0)
	writeOlderThan(t.context.window, "2026-11-01")
	t.is(readOlderThanValue(t.context.window), "2026-11-01")
	writeOlderThan(t.context.window, "")
	t.is(readOlderThanValue(t.context.window), "")
})

test("the newest rows are kept before an old cutoff is applied", t => {
	writeKeepNewest(t.context.window, 1)
	writeOlderThan(t.context.window, "2020-01-01")
	const old = datedRow(t.context.document, "2019-01-01T00:00:00.000Z")
	const state = { keptNewest: 0 }
	t.is(decideUnsend(old, t.context.window, state, NOW), "keep-newest")
	t.is(decideUnsend(old, t.context.window, state, NOW), "unsend")
	t.is(state.keptNewest, 1)
})

test("a cutoff leaves undated and newer rows alone", t => {
	writeOlderThan(t.context.window, "2026-11-01")
	const state = { keptNewest: 0 }
	const undated = t.context.document.createElement("div")
	undated.textContent = "no stamp"
	t.is(decideUnsend(undated, t.context.window, state, NOW), "keep-date")
	const newer = datedRow(t.context.document, new Date(2026, 10, 2, 12).toISOString())
	t.is(decideUnsend(newer, t.context.window, state, NOW), "keep-date")
	const older = datedRow(t.context.document, new Date(2026, 9, 31, 12).toISOString())
	t.is(decideUnsend(older, t.context.window, state, NOW), "unsend")
})

/**
 * @param {Document} document
 * @param {string} html
 * @returns {HTMLDivElement}
 */
function rowOf(document, html) {
	const element = document.createElement("div")
	element.innerHTML = html
	return element
}

test("both ends of a date range are included", t => {
	const { window, document } = t.context
	writeDateRange(window, { from: "2026-10-30", to: "2026-10-31" })
	t.deepEqual(readDateRange(window), { from: "2026-10-30", to: "2026-10-31" })
	const decide = (...date) => decideUnsend(datedRow(document, new Date(...date).toISOString()), window, { keptNewest: 0 }, NOW)
	t.is(decide(2026, 9, 29, 23, 59), "keep-date")
	t.is(decide(2026, 9, 30, 0, 0), "unsend")
	t.is(decide(2026, 9, 31, 23, 59), "unsend")
	t.is(decide(2026, 10, 1, 0, 0), "keep-date")
	t.false(isRangeReversed(window))
	writeDateRange(window, { from: "2026-10-30", to: "2026-10-29" })
	t.true(isRangeReversed(window))
})

test("a half-typed year is a date, not an empty filter", t => {
	writeDateRange(t.context.window, { from: "", to: "0002-10-31" })
	t.is(readDateRange(t.context.window).to, "0002-10-31")
	const old = datedRow(t.context.document, "2019-01-01T00:00:00.000Z")
	t.is(decideUnsend(old, t.context.window, { keptNewest: 0 }, NOW), "keep-date")
})

test("a guessed day never passes a range with a start", t => {
	const { window, document } = t.context
	writeDateRange(window, { from: "2026-11-03", to: "" })
	const list = rowOf(document, "<div>Tuesday 3:05 PM</div><div>hello</div>")
	// NOW is a Tuesday, so that separator can mean today or a week ago.
	t.is(NOW.getDay(), 2)
	t.is(decideUnsend(list.lastElementChild, window, { keptNewest: 0 }, NOW), "keep-date")
	const clock = rowOf(document, "<div aria-label='3:05 PM'>hello</div>").firstElementChild
	t.is(decideUnsend(clock, window, { keptNewest: 0 }, NOW), "keep-date")
	t.true(awaitsDate(clock, window))
	t.false(awaitsDate(list.lastElementChild, window))
	list.firstElementChild.textContent = "3:05 PM"
	t.is(decideUnsend(list.lastElementChild, window, { keptNewest: 0 }, NOW), "unsend")
})

test("presets count from today", t => {
	t.deepEqual(presetRange("week", NOW), { from: "2026-10-28", to: "" })
	t.deepEqual(presetRange("before-month", NOW), { from: "", to: "2026-10-03" })
	t.deepEqual(presetRange("any", NOW), { from: "", to: "" })
})

test("word filters", t => {
	const { window, document } = t.context
	const decide = (html) => decideUnsend(rowOf(document, html), window, { keptNewest: 0 }, NOW)
	writeMessageFilters(window, { only: "party,  See YOU" })
	t.is(decide("<span>see   you there</span>"), "unsend")
	t.is(decide("<span>hello</span>"), "keep-words")
	t.is(decide(`<span>${"long ".repeat(200)} party</span>`), "unsend")
	writeMessageFilters(window, { except: "hello world" })
	t.is(decide("<span>party hello</span><span>World</span>"), "keep-words")
	writeMessageFilters(window, { only: " , " , except: "" })
	t.is(decide("<span>anything</span>"), "keep-words")
	writeMessageFilters(window, { only: "" })
	t.is(decide("<span>anything</span>"), "unsend")
})

test("type filter keeps what it cannot tell", t => {
	const { window, document } = t.context
	const decide = (html) => decideUnsend(rowOf(document, html), window, { keptNewest: 0 }, NOW)
	const voice = "<button aria-label='Play'><svg></svg></button><span>0:07</span>"
	const unclear = "<svg></svg><span>0:07</span>"
	const emoji = "<img alt='😂'>"
	writeMessageFilters(window, { kind: "media" })
	t.is(decide("<img src='a.jpg' alt='Photo'>"), "unsend")
	t.is(decide(voice), "unsend")
	t.deepEqual(["<span>hi</span>", unclear, emoji, "<span>hi</span><img alt='Ada profile picture'>"].map(decide), Array(4).fill("keep-kind"))
	writeMessageFilters(window, { kind: "text" })
	t.deepEqual(["<span>hi</span>", emoji].map(decide), ["unsend", "unsend"])
	t.deepEqual(["<img src='a.jpg' alt='Photo'>", voice, unclear].map(decide), Array(3).fill("keep-kind"))
})
