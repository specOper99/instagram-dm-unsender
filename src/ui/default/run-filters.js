/** @module run-filters Which rows a run is allowed to touch */

import { rowsOnScreen } from "./dom-lookup.js"
import { locateTime, sentBefore } from "./message-time.js"
import { messageKind, rowBody } from "./row-content.js"

const KEEP_KEY = "idmu-keep-newest"
const DATE_KEY = "idmu-older-than"
const FROM_KEY = "idmu-date-from"
const ONLY_KEY = "idmu-only-words"
const EXCEPT_KEY = "idmu-except-words"
const KIND_KEY = "idmu-kind"
const LIMIT_KEY = "idmu-limit"
const COUNT_MAX = 9999
const WORDS_MAX = 300

/** Ready-made date ranges, in days from today. A missing side is open. */
export const DATE_PRESETS = [
	{ id: "any", label: "Any time" },
	{ id: "today", label: "Today", from: 0 },
	{ id: "week", label: "Last 7 days", from: -6 },
	{ id: "month", label: "Last 30 days", from: -29 },
	{ id: "before-month", label: "Older than 30 days", to: -31 },
	{ id: "before-year", label: "Older than a year", to: -366 },
]

/**
 * @param {Window} window
 * @param {string} key
 * @returns {string}
 */
function readText(window, key) {
	try {
		return window.localStorage.getItem(key) || ""
	} catch (error) {
		console.debug(error)
		return ""
	}
}

/**
 * @param {Window} window
 * @param {string} key
 * @param {string} value Empty removes it
 */
function writeText(window, key, value) {
	try {
		if (value) {
			window.localStorage.setItem(key, value)
		} else {
			window.localStorage.removeItem(key)
		}
	} catch (error) {
		console.debug(error)
	}
}

/**
 * Typing a year into a date field passes through years like 0002, and Date reads those as 1902.
 *
 * @param {number} year
 * @param {number} month
 * @param {number} day
 * @returns {Date} Local midnight
 */
function localDay(year, month, day) {
	const date = new Date(2000, 0, 1)
	date.setFullYear(year, month, day)
	return date
}

/**
 * @param {string} value
 * @returns {Date|null} Local midnight at the start of that day
 */
function parseDay(value) {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(value || "")) {
		return null
	}
	const [year, month, day] = value.split("-").map(Number)
	const date = localDay(year, month - 1, day)
	if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
		return null
	}
	return date
}

/**
 * @param {Date} date
 * @param {number} [days=0]
 * @returns {string} The day that many days away, as a date field writes it
 */
export function dayValue(date, days = 0) {
	const moved = localDay(date.getFullYear(), date.getMonth(), date.getDate() + days)
	const pad = (number, size) => String(number).padStart(size, "0")
	return `${pad(moved.getFullYear(), 4)}-${pad(moved.getMonth() + 1, 2)}-${pad(moved.getDate(), 2)}`
}

/**
 * First and last day to touch, both included. Empty means open on that side.
 * The end is stored as the day after it, the way "Older than" stored its date, so a saved one keeps its meaning.
 *
 * @param {Window} window
 * @returns {{ from: string, to: string }}
 */
export function readDateRange(window) {
	const from = readText(window, FROM_KEY)
	const cutoff = readOlderThan(window)
	return { from: parseDay(from) ? from : "", to: cutoff ? dayValue(cutoff, -1) : "" }
}

/**
 * @param {Window} window
 * @param {{ from: string, to: string }} range
 */
export function writeDateRange(window, { from, to }) {
	writeText(window, FROM_KEY, parseDay(from) ? from : "")
	const last = parseDay(to)
	writeOlderThan(window, last ? dayValue(last, 1) : "")
}

/**
 * @param {string} id
 * @param {Date} [now]
 * @returns {{ from: string, to: string }}
 */
export function presetRange(id, now = new Date()) {
	const preset = DATE_PRESETS.find(entry => entry.id === id) || {}
	return {
		from: preset.from === undefined ? "" : dayValue(now, preset.from),
		to: preset.to === undefined ? "" : dayValue(now, preset.to),
	}
}

/**
 * @param {Window} window
 * @returns {boolean} True when the range ends before it starts, so it matches nothing
 */
export function isRangeReversed(window) {
	const { from, to } = readDateRange(window)
	return from !== "" && to !== "" && from > to
}

/**
 * @param {Window} window
 * @returns {{ only: string, except: string, kind: "all"|"text"|"media", limit: number }}
 */
export function readMessageFilters(window) {
	const kind = readText(window, KIND_KEY)
	const limit = Math.floor(Number(readText(window, LIMIT_KEY)))
	return {
		only: readText(window, ONLY_KEY),
		except: readText(window, EXCEPT_KEY),
		kind: kind === "text" || kind === "media" ? kind : "all",
		limit: limit > 0 ? Math.min(COUNT_MAX, limit) : 0,
	}
}

/**
 * @param {Window} window
 * @param {{ only?: string, except?: string, kind?: string, limit?: string|number }} changes
 */
export function writeMessageFilters(window, changes) {
	const next = { ...readMessageFilters(window), ...changes }
	const limit = Math.floor(Number(next.limit))
	writeText(window, ONLY_KEY, String(next.only || "").trim().slice(0, WORDS_MAX))
	writeText(window, EXCEPT_KEY, String(next.except || "").trim().slice(0, WORDS_MAX))
	writeText(window, KIND_KEY, next.kind === "text" || next.kind === "media" ? next.kind : "")
	writeText(window, LIMIT_KEY, limit > 0 ? String(Math.min(COUNT_MAX, limit)) : "")
}

/**
 * @param {Window} window
 */
export function clearFilters(window) {
	writeKeepNewest(window, 0)
	writeDateRange(window, { from: "", to: "" })
	writeMessageFilters(window, { only: "", except: "", kind: "all", limit: 0 })
}

/**
 * @param {Window} window
 * @returns {number} How many filters narrow a run
 */
export function countFilters(window) {
	const { from, to } = readDateRange(window)
	const { only, except, kind, limit } = readMessageFilters(window)
	return [readKeepNewest(window) > 0, from || to, only, except, kind !== "all", limit > 0].filter(Boolean).length
}

/**
 * @param {string} text
 * @returns {string}
 */
function fold(text) {
	return String(text || "").normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase()
}

/**
 * @param {string} text
 * @param {string} list Words or phrases separated by commas. Any one of them is enough.
 * @returns {boolean}
 */
function containsAny(text, list) {
	const folded = fold(text)
	return list.split(/[,،]/).map(fold).some(word => word !== "" && folded.includes(word))
}

/**
 * @param {Window} window
 * @returns {number}
 */
export function readKeepNewest(window) {
	try {
		const raw = window.localStorage.getItem(KEEP_KEY)
		if (raw === null || raw === "") {
			return 0
		}
		const value = Math.floor(Number(raw))
		if (!Number.isFinite(value) || value < 0) {
			return 0
		}
		return Math.min(9999, value)
	} catch (error) {
		console.debug(error)
		return 0
	}
}

/**
 * @param {Window} window
 * @param {number} count
 */
export function writeKeepNewest(window, count) {
	try {
		const value = Math.floor(Number(count))
		const stored = Number.isFinite(value) && value > 0 ? Math.min(9999, value) : 0
		window.localStorage.setItem(KEEP_KEY, String(stored))
	} catch (error) {
		console.debug(error)
	}
}

/**
 * @param {Window} window
 * @returns {string}
 */
export function readOlderThanValue(window) {
	try {
		const raw = window.localStorage.getItem(DATE_KEY) || ""
		return /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : ""
	} catch (error) {
		console.debug(error)
		return ""
	}
}

/**
 * Local midnight at the start of the chosen day. Empty means no cutoff.
 *
 * @param {Window} window
 * @returns {Date|null}
 */
export function readOlderThan(window) {
	return parseDay(readOlderThanValue(window))
}

/**
 * @param {Window} window
 * @param {string} value
 */
export function writeOlderThan(window, value) {
	try {
		if (/^\d{4}-\d{2}-\d{2}$/.test(value || "")) {
			window.localStorage.setItem(DATE_KEY, value)
			return
		}
		window.localStorage.removeItem(DATE_KEY)
	} catch (error) {
		console.debug(error)
	}
}

/**
 * True when the row was sent inside the chosen dates. No dates means every row.
 * A row whose day is unknown, or only guessed, is left alone.
 *
 * @param {Element} element
 * @param {Window} window
 * @param {Date} [now]
 * @returns {boolean}
 */
export function passesDateFilter(element, window, now = new Date()) {
	const from = parseDay(readDateRange(window).from)
	const cutoff = readOlderThan(window)
	if (!from && !cutoff) {
		return true
	}
	const { time, certain } = locateTime(element, now)
	if (certain) {
		return (!from || time.getTime() >= from.getTime()) && (!cutoff || time.getTime() < cutoff.getTime())
	}
	if (from) {
		return false
	}
	// The separator after the row proves it is old enough. Nothing proves that a row is new enough.
	const bound = sentBefore(element, now)
	return Boolean(bound) && bound.getTime() <= cutoff.getTime()
}

/**
 * True when dates are chosen and the row's date separator may still be on an unloaded page.
 *
 * @param {Element} element
 * @param {Window} window
 * @returns {boolean}
 */
export function awaitsDate(element, window) {
	return !passesDateFilter(element, window) && locateTime(element).open
}

/**
 * A range with a start ends the run early, so it has to begin at the newest message.
 * Begun further up, it would stop at once and call it done.
 *
 * @param {Window} window
 * @returns {boolean}
 */
export function hasRangeStart(window) {
	return readDateRange(window).from !== ""
}

/**
 * True when everything on screen is older than the first chosen day.
 * What is further up is older still, so there is no reason to load it.
 *
 * @param {Element|null} root
 * @param {Window} window
 * @returns {boolean}
 */
export function isPastRange(root, window) {
	const from = parseDay(readDateRange(window).from)
	if (!from || !root) {
		return false
	}
	const rows = rowsOnScreen(root, window)
	return rows.length > 0 && rows.every(row => {
		const { time, certain } = locateTime(row)
		return certain && time.getTime() < from.getTime()
	})
}

/**
 * What the message holds, against the word and type filters.
 * Protected words are looked for in everything the row shows, so a doubtful match keeps the message.
 *
 * @param {Element} element
 * @param {Window} window
 * @returns {"unsend"|"keep-words"|"keep-kind"}
 */
function decideByContent(element, window) {
	const { only, except, kind } = readMessageFilters(window)
	if (kind !== "all" && messageKind(element) !== kind) {
		return "keep-kind"
	}
	if (!only && !except) {
		return "unsend"
	}
	const { text } = rowBody(element, Infinity)
	if (except && (containsAny(text, except) || containsAny(element.textContent, except))) {
		return "keep-words"
	}
	return only && !containsAny(text, only) ? "keep-words" : "unsend"
}

/**
 * Newest-first walk. The first N own messages are kept even when they are older than the cutoff.
 *
 * @param {Element} element
 * @param {Window} window
 * @param {{ keptNewest: number }} state
 * @param {Date} [now]
 * @returns {"unsend"|"keep-newest"|"keep-date"|"keep-words"|"keep-kind"}
 */
export function decideUnsend(element, window, state, now = new Date()) {
	if (state.keptNewest < readKeepNewest(window)) {
		state.keptNewest++
		return "keep-newest"
	}
	if (!passesDateFilter(element, window, now)) {
		return "keep-date"
	}
	return decideByContent(element, window)
}
