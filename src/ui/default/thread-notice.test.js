import { test } from "../../../test/setup.js"
import { messageTime } from "./message-time.js"
import { collapseUnavailableCards, loadNextPage, restoreCollapsedUnavailable } from "./page-scroll.js"
import { isNoticeText } from "./strings.js"
import { isNotice } from "./thread-notice.js"

const NOTICES = [
	"You started an audio call",
	"Ada started a video chat",
	"Audio call ended",
	"Video chat ended 3:05 PM",
	"Audio call ended Call back",
	"Missed video call",
	"You missed an audio call",
	"Missed audio call from Ada",
	"Ada took a screenshot",
	"You took a screenshot.",
	"Ada changed the theme to Love",
	"You turned on vanish mode",
	"بدأت مكالمة صوتية",
	"Ada played emoji pong",
	"You scored 12 in Emoji Pong 🏓",
]
const MESSAGES = [
	"call me when the audio call ended and you are free",
	"did you take a screenshot?",
	"call",
	"the video call was great, thanks",
	"I took a screenshot of it yesterday, want me to send you the whole thing later tonight or tomorrow morning?",
	"3:05 PM",
	"Yesterday",
]

/**
 * A reversed thread where row 0 is the newest, 50px each, in a 500px pane.
 * Collapsed rows take no space, and `pushes` says which scroll positions the chat refuses.
 */
function thread(t, texts, pushes = () => false) {
	const { document, window } = t.context
	Object.defineProperty(window, "innerHeight", { configurable: true, value: 500 })
	const root = document.createElement("div")
	root.style.flexDirection = "column-reverse"
	const list = document.createElement("div")
	root.append(list)
	document.body.append(root)
	const shown = () => [...list.children].filter(row => row.style.display !== "none")
	let top = 0
	Object.defineProperty(root, "clientHeight", { value: 500 })
	Object.defineProperty(root, "scrollHeight", { get: () => Math.max(500, shown().length * 50) })
	Object.defineProperty(root, "scrollTop", {
		get: () => top,
		set(value) {
			const next = Math.min(0, Math.max(value, 500 - root.scrollHeight))
			const before = top
			top = next
			if (next < before && pushes(rows.filter(row => onScreen(row)))) {
				top = before
			}
		},
	})
	root.getBoundingClientRect = () => ({ top: 0, bottom: 500, y: 0, height: 500, width: 400, left: 0, right: 400 })
	list.getBoundingClientRect = () => ({ top: 0, height: root.scrollHeight, width: 400 })
	const onScreen = (row) => {
		const { height, bottom, top: y } = row.getBoundingClientRect()
		return height > 0 && bottom > 0 && y < 500
	}
	const rows = texts.map(text => {
		const row = document.createElement("div")
		row.innerHTML = `<div${isNoticeText(text) || text.startsWith("*") ? "" : " style='justify-content: flex-end'"}><span>${text}</span></div>`
		list.prepend(row)
		row.getBoundingClientRect = () => {
			const visible = shown()
			const index = visible.indexOf(row)
			if (index < 0) {
				return { top: 0, y: 0, x: 0, height: 0, bottom: 0, left: 0, right: 0, width: 0 }
			}
			const y = 450 - (visible.length - 1 - index) * 50 - top
			return { top: y, y, x: 0, height: 50, bottom: y + 50, left: 0, right: 400, width: 400 }
		}
		return row
	})
	return { root, rows, onScreen }
}

const fill = (count, name) => Array.from({ length: count }, (_, index) => `${name} ${index}`)

test("call and screenshot lines are told from messages about them", t => {
	NOTICES.forEach(text => t.true(isNoticeText(text), text))
	MESSAGES.forEach(text => t.false(isNoticeText(text), text))
})

test("a notice you typed yourself is a message", t => {
	const own = t.context.document.createElement("div")
	own.innerHTML = "<div style='justify-content: flex-end'><span>Audio call ended</span></div>"
	t.context.document.body.append(own)
	t.false(isNotice(own))
	own.firstChild.style.justifyContent = "center"
	t.true(isNotice(own))
})

test("a message about emoji pong is unsent like any other", t => {
	const own = t.context.document.createElement("div")
	own.innerHTML = "<div style='justify-content: flex-end'><span>want to play emoji pong?</span></div>"
	t.context.document.body.append(own)
	t.false(isNotice(own))
})

test("a notice with a clock is not a date separator", t => {
	const list = t.context.document.createElement("div")
	list.innerHTML = "<div>Dec 3, 2026, 9:00 AM</div><div>Missed audio call 3:05 PM</div><div>hello</div>"
	t.context.document.body.append(list)
	t.deepEqual(messageTime(list.lastChild, new Date(2026, 11, 20)), new Date(2026, 11, 3, 9))
})

test("collapsing notices keeps the rows not looked at yet on the next screen", async t => {
	const { root, rows, onScreen } = thread(t, [...fill(8, "newer"), ...Array(12).fill("Audio call ended"), ...fill(30, "older")])
	t.is(collapseUnavailableCards(root), 12)
	t.true(onScreen(rows[7]))
	t.true(onScreen(rows[20]))
	const seen = new Set()
	for (let step = 0; step < 30; step++) {
		rows.filter(onScreen).forEach(row => seen.add(row))
		if (await loadNextPage(root, t.context.window) === "done") {
			break
		}
	}
	t.is(seen.size, 38)
	restoreCollapsedUnavailable(t.context.window)
	t.true(rows.every(row => row.style.display === ""))
})

test("a row that held a notice comes back when it holds a message", t => {
	const { root, rows } = thread(t, ["Audio call ended", ...fill(14, "message")])
	collapseUnavailableCards(root)
	t.is(rows[0].style.display, "none")
	rows[0].querySelector("span").textContent = "a new message"
	collapseUnavailableCards(root)
	t.is(rows[0].style.display, "")
})

test("a chat that is pushed back at once is reported, and the place is kept", async t => {
	const { root } = thread(t, [...fill(11, "newer"), "* a card", ...fill(30, "older")], visible => visible.some(row => row.textContent.startsWith("*")))
	t.is(await loadNextPage(root, t.context.window), "pushed")
	t.is(root.scrollTop, 0)
})
