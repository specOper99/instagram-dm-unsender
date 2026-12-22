/** @module message-time Read a chat row's time without trusting the message text */

import { hasOwnBubble } from "./row-content.js"

const HEADING_HOPS = 400

const MONTHS = {
	jan: 0,
	january: 0,
	feb: 1,
	february: 1,
	mar: 2,
	march: 2,
	apr: 3,
	april: 3,
	may: 4,
	jun: 5,
	june: 5,
	jul: 6,
	july: 6,
	aug: 7,
	august: 7,
	sep: 8,
	sept: 8,
	september: 8,
	oct: 9,
	october: 9,
	nov: 10,
	november: 10,
	dec: 11,
	december: 11,
}

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"]
const WEEKDAY_SHORT = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"]

/**
 * @param {Date} now
 * @returns {Date}
 */
function startOfDay(now) {
	return new Date(now.getFullYear(), now.getMonth(), now.getDate())
}

/**
 * @param {number} year
 * @param {number} month
 * @param {number} day
 * @returns {Date|null}
 */
function calendarDate(year, month, day) {
	const date = new Date(year, month, day)
	if (date.getFullYear() !== year || date.getMonth() !== month || date.getDate() !== day) {
		return null
	}
	return date
}

/**
 * @param {string} value
 * @returns {Date|null}
 */
function parseDatetimeAttr(value) {
	if (!value) {
		return null
	}
	const date = new Date(value)
	if (Number.isNaN(date.getTime())) {
		return null
	}
	return date
}

/**
 * @param {string} value
 * @returns {{ hours: number, minutes: number }|null}
 */
function parseClock(value) {
	const match = String(value || "").trim().match(/^(\d{1,2}):(\d{2})\s*([ap]m)?$/i)
	if (!match) {
		return null
	}
	let hours = Number(match[1])
	const minutes = Number(match[2])
	if (minutes > 59 || hours > 23) {
		return null
	}
	const meridian = (match[3] || "").toLowerCase()
	if (meridian) {
		if (hours < 1 || hours > 12) {
			return null
		}
		if (meridian === "pm" && hours < 12) {
			hours += 12
		}
		if (meridian === "am" && hours === 12) {
			hours = 0
		}
	}
	return { hours, minutes }
}

/**
 * @param {string} name
 * @param {Date} now
 * @returns {Date|null}
 */
function weekdayDate(name, now) {
	const lower = name.toLowerCase()
	let index = WEEKDAYS.indexOf(lower)
	if (index < 0) {
		index = WEEKDAY_SHORT.indexOf(lower)
	}
	if (index < 0) {
		return null
	}
	const date = startOfDay(now)
	const delta = (date.getDay() - index + 7) % 7
	date.setDate(date.getDate() - delta)
	return date
}

/**
 * A date separator, not a sentence that mentions a date.
 *
 * @param {string} text
 * @param {Date} now
 * @returns {Date|null}
 */
export function parseDateHeading(text, now = new Date()) {
	const clean = String(text || "").replace(/\s+/g, " ").trim()
	if (!clean || clean.length > 40) {
		return null
	}
	const lower = clean.toLocaleLowerCase()
	if (lower === "today") {
		return startOfDay(now)
	}
	if (lower === "yesterday") {
		const date = startOfDay(now)
		date.setDate(date.getDate() - 1)
		return date
	}
	const clock = parseClock(clean)
	if (clock) {
		const date = startOfDay(now)
		date.setHours(clock.hours, clock.minutes, 0, 0)
		return date
	}
	const dayAndClock = clean.match(/^(.+?),?(?:\s+at)?\s+(\d{1,2}:\d{2}(?:\s*[ap]m)?)$/i)
	if (dayAndClock) {
		const day = parseClock(dayAndClock[1]) ? null : parseDateHeading(dayAndClock[1], now)
		const time = parseClock(dayAndClock[2])
		if (!day || !time) {
			return null
		}
		day.setHours(time.hours, time.minutes, 0, 0)
		return day
	}
	const week = weekdayDate(lower, now)
	if (week && (WEEKDAYS.includes(lower) || WEEKDAY_SHORT.includes(lower))) {
		return week
	}
	let match = lower.match(/^([a-z]+)\s+(\d{1,2})(?:,?\s+(\d{4}))?$/)
	if (match && MONTHS[match[1]] != null) {
		const year = match[3] ? Number(match[3]) : inferYear(MONTHS[match[1]], Number(match[2]), now)
		return calendarDate(year, MONTHS[match[1]], Number(match[2]))
	}
	match = lower.match(/^(\d{1,2})\s+([a-z]+)(?:\s+(\d{4}))?$/)
	if (match && MONTHS[match[2]] != null) {
		const year = match[3] ? Number(match[3]) : inferYear(MONTHS[match[2]], Number(match[1]), now)
		return calendarDate(year, MONTHS[match[2]], Number(match[1]))
	}
	match = clean.match(/^(\d{4})-(\d{2})-(\d{2})$/)
	if (match) {
		return calendarDate(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
	}
	return null
}

/**
 * A month and day with no year is this year, or last year when that day has not happened yet.
 *
 * @param {number} month
 * @param {number} day
 * @param {Date} now
 * @returns {number}
 */
function inferYear(month, day, now) {
	const thisYear = calendarDate(now.getFullYear(), month, day)
	if (thisYear && thisYear.getTime() > now.getTime() + 36 * 60 * 60 * 1000) {
		return now.getFullYear() - 1
	}
	return now.getFullYear()
}

/**
 * @param {Element} element
 * @returns {Date|null}
 */
function absoluteOn(element) {
	const timed = element.querySelector("time[datetime]")
	if (!timed) {
		return null
	}
	return parseDatetimeAttr(timed.getAttribute("datetime"))
}

/**
 * @param {Element} element
 * @returns {{ hours: number, minutes: number }|null}
 */
function clockOn(element) {
	const timed = element.querySelector("time")
	if (timed && !timed.getAttribute("datetime")) {
		const clock = parseClock((timed.textContent || "").trim())
		if (clock) {
			return clock
		}
	}
	for (const attr of ["title", "aria-label"]) {
		const clock = parseClock(element.getAttribute(attr) || "")
		if (clock) {
			return clock
		}
	}
	return null
}

/**
 * A message can read "Yesterday" or "10:30". A separator is centred and has no bubble, avatar, or button.
 *
 * @param {Element} element
 * @returns {boolean}
 */
function looksLikeMessage(element) {
	if (element.querySelector("img, video, button, [role=button]") || hasOwnBubble(element, element.ownerDocument.defaultView)) {
		return true
	}
	const range = element.ownerDocument.createRange()
	range.selectNodeContents(element)
	const row = element.getBoundingClientRect()
	const text = typeof range.getBoundingClientRect === "function" ? range.getBoundingClientRect() : null
	if (!text?.width || !row.width || text.width > row.width * 0.9) {
		return false
	}
	return Math.abs((text.left + text.right) / 2 - (row.left + row.right) / 2) > row.width * 0.1
}

/**
 * A weekday name that is also today's can mean today, or the same day last week.
 *
 * @param {string} text
 * @param {Date} now
 * @returns {boolean}
 */
function isVagueDay(text, now) {
	const word = text.trim().toLowerCase().split(/[\s,]/)[0]
	return word === WEEKDAYS[now.getDay()] || word === WEEKDAY_SHORT[now.getDay()]
}

/**
 * Nearest date separator on one side of the row.
 * A separator that cannot be read stops the search. Skipping it would date the row by an
 * older separator, and a message newer than the cutoff would be unsent.
 *
 * @param {Element} element
 * @param {Date} now
 * @param {boolean} older Search toward older messages
 * @returns {{ date: Date|null, found: boolean, vague?: boolean }}
 */
function nearestHeading(element, now, older) {
	const parent = element.parentElement
	const reversed = Boolean(parent) && element.ownerDocument.defaultView.getComputedStyle(parent).flexDirection === "column-reverse"
	const step = older === reversed ? "nextElementSibling" : "previousElementSibling"
	let cursor = element[step]
	for (let hops = 0; cursor && hops < HEADING_HOPS; hops++) {
		const absolute = absoluteOn(cursor)
		if (absolute) {
			return { date: absolute, found: true }
		}
		const text = (cursor.textContent || "").replace(/\s+/g, " ").trim()
		if (text.length > 0 && text.length <= 40) {
			const date = parseDateHeading(text, now)
			const dated = date || /\d{1,2}:\d{2}|\b(?:19|20)\d{2}\b/.test(text)
			if (dated && !looksLikeMessage(cursor)) {
				return { date, found: true, vague: isVagueDay(text, now) }
			}
		}
		cursor = cursor[step]
	}
	// Rows left over means the search gave up, not that the separator is still to load.
	return { date: null, found: Boolean(cursor) }
}

/**
 * Start of the group after this row. The row is older than that, even when its own date is not loaded yet.
 *
 * @param {Element} element
 * @param {Date} [now]
 * @returns {Date|null}
 */
export function sentBefore(element, now = new Date()) {
	return nearestHeading(element, now, false).date
}

/**
 * When the row was sent, and how far that can be trusted.
 * Message text is ignored, so "see you Oct 2" is not a timestamp.
 *
 * @param {Element} element
 * @param {Date} [now]
 * @returns {{ time: Date|null, certain: boolean, open: boolean }} Not certain: the day is a guess. Open: its separator is not loaded yet
 */
export function locateTime(element, now = new Date()) {
	const absolute = absoluteOn(element)
	if (absolute) {
		return { time: absolute, certain: true, open: false }
	}
	const { date: heading, found, vague } = nearestHeading(element, now, true)
	if (found && !heading) {
		return { time: null, certain: false, open: false }
	}
	const clock = clockOn(element)
	if (heading) {
		const time = new Date(heading.getTime())
		if (clock) {
			time.setHours(clock.hours, clock.minutes, 0, 0)
		}
		return { time, certain: !vague, open: false }
	}
	for (const attr of ["title", "aria-label"]) {
		const value = element.getAttribute(attr) || ""
		const parsed = parseDateHeading(value, now)
		if (parsed) {
			const certain = !parseClock(value) && !isVagueDay(value, now)
			return { time: parsed, certain, open: !certain }
		}
	}
	if (clock) {
		const today = startOfDay(now)
		today.setHours(clock.hours, clock.minutes, 0, 0)
		return { time: today, certain: false, open: true }
	}
	return { time: null, certain: false, open: true }
}

/**
 * When the row was sent. Null when the row does not carry a date.
 *
 * @param {Element} element
 * @param {Date} [now]
 * @returns {Date|null}
 */
export function messageTime(element, now = new Date()) {
	return locateTime(element, now).time
}
