import { test } from "../../../test/setup.js"
import { isIncomingMessage, removeOwnReaction } from "./reaction-lookup.js"

function incomingRow(document, label) {
	const row = document.createElement("div")
	row.textContent = "Their message"
	const chip = document.createElement("div")
	chip.setAttribute("role", "button")
	chip.setAttribute("aria-label", label)
	chip.textContent = "❤️"
	row.append(chip)
	return { row, chip }
}

test("removeOwnReaction clicks a labeled remove control on an incoming message", async t => {
	const { row, chip } = incomingRow(t.context.document, "Remove ❤️ reaction")
	let clicks = 0
	chip.addEventListener("click", () => {
		clicks++
		chip.remove()
	})
	t.context.mountElement.append(row)
	t.is(await removeOwnReaction(row, t.context.window), "removed")
	t.is(clicks, 1)
})

test("a flex-end reaction badge stays on their message", async t => {
	const row = t.context.document.createElement("div")
	row.textContent = "Their message"
	const badge = t.context.document.createElement("div")
	badge.style.justifyContent = "flex-end"
	const chip = t.context.document.createElement("div")
	chip.setAttribute("role", "button")
	chip.setAttribute("aria-label", "1 reaction")
	chip.textContent = "❤️"
	badge.append(chip, t.context.document.createTextNode(" 1 reaction"))
	row.append(badge)
	t.context.mountElement.append(row)
	t.true(isIncomingMessage(row, t.context.window))
	let clicks = 0
	chip.addEventListener("click", () => {
		clicks++
		chip.remove()
	})
	t.is(await removeOwnReaction(row, t.context.window), "removed")
	t.is(clicks, 1)
})

test("removeOwnReaction ignores an outgoing message", async t => {
	const { row, chip } = incomingRow(t.context.document, "Remove ❤️ reaction")
	row.style.justifyContent = "flex-end"
	let clicks = 0
	chip.addEventListener("click", () => {
		clicks++
	})
	t.context.mountElement.append(row)
	t.false(isIncomingMessage(row, t.context.window))
	t.is(await removeOwnReaction(row, t.context.window), "none")
	t.is(clicks, 0)
})

test("removeOwnReaction clicks Select to Remove after the reaction chip", async t => {
	const row = t.context.document.createElement("div")
	row.textContent = "Their message"
	const chip = t.context.document.createElement("div")
	chip.setAttribute("role", "button")
	chip.setAttribute("aria-label", "1 reaction")
	chip.textContent = "❤️"
	const action = t.context.document.createElement("button")
	action.textContent = "Select to Remove"
	let confirmClicks = 0
	action.addEventListener("click", () => {
		confirmClicks++
		chip.remove()
	})
	chip.addEventListener("click", () => {
		const popup = t.context.document.createElement("div")
		popup.append(action)
		t.context.document.body.append(popup)
	})
	row.append(chip)
	t.context.mountElement.append(row)
	t.is(await removeOwnReaction(row, t.context.window), "removed")
	t.is(confirmClicks, 1)
})

test("removeOwnReaction does not count an emoji click that never confirms", async t => {
	const row = t.context.document.createElement("div")
	row.textContent = "Their message"
	const chip = t.context.document.createElement("div")
	chip.setAttribute("role", "button")
	chip.textContent = "❤️"
	let clicks = 0
	chip.addEventListener("click", () => {
		clicks++
	})
	row.append(chip)
	t.context.mountElement.append(row)
	t.is(await removeOwnReaction(row, t.context.window), "missed")
	t.is(clicks, 1)
})

test("removeOwnReaction uses the React onClick when programmatic click is ignored", async t => {
	const row = t.context.document.createElement("div")
	row.textContent = "Their message"
	const chip = t.context.document.createElement("div")
	chip.setAttribute("role", "button")
	chip.setAttribute("aria-label", "1 reaction")
	chip.textContent = "❤️"
	const action = t.context.document.createElement("button")
	action.textContent = "Select to Remove"
	let reactClicks = 0
	let confirmClicks = 0
	chip.__reactProps$idmu = {
		onClick() {
			reactClicks++
			const popup = t.context.document.createElement("div")
			popup.append(action)
			t.context.document.body.append(popup)
		},
	}
	action.addEventListener("click", () => {
		confirmClicks++
		chip.remove()
	})
	chip.addEventListener("click", () => {
		t.fail("native click should not run when React onClick exists")
	})
	row.append(chip)
	t.context.mountElement.append(row)
	t.is(await removeOwnReaction(row, t.context.window), "removed")
	t.is(reactClicks, 1)
	t.is(confirmClicks, 1)
})

test("removeOwnReaction leaves someone else's reaction list alone", async t => {
	const row = t.context.document.createElement("div")
	row.textContent = "Their message"
	const opener = t.context.document.createElement("div")
	opener.setAttribute("role", "button")
	opener.setAttribute("aria-label", "React")
	row.append(opener)
	const stranger = t.context.document.createElement("button")
	stranger.textContent = "Alex"
	let strangerClicks = 0
	opener.addEventListener("click", () => {
		const tray = t.context.document.createElement("div")
		tray.setAttribute("role", "dialog")
		tray.append(stranger)
		t.context.document.body.append(tray)
	})
	stranger.addEventListener("click", () => {
		strangerClicks++
	})
	t.context.mountElement.append(row)
	t.is(await removeOwnReaction(row, t.context.window), "none")
	t.is(strangerClicks, 0)
})

test("removeOwnReaction does not press a page-level Remove or the word you", async t => {
	const { row, chip } = incomingRow(t.context.document, "1 reaction")
	const remove = t.context.document.createElement("button")
	remove.textContent = "Remove"
	const you = t.context.document.createElement("div")
	you.setAttribute("role", "button")
	you.textContent = "you"
	let bad = 0
	remove.addEventListener("click", () => {
		bad++
	})
	you.addEventListener("click", () => {
		bad++
	})
	t.context.document.body.append(remove, you, row)
	t.is(await removeOwnReaction(row, t.context.window), "missed")
	t.is(bad, 0)
})

test("removeOwnReaction reports a refusal when the chip stays after confirm", async t => {
	const row = t.context.document.createElement("div")
	row.textContent = "Their message"
	const chip = t.context.document.createElement("div")
	chip.setAttribute("role", "button")
	chip.setAttribute("aria-label", "1 reaction")
	chip.textContent = "❤️"
	const action = t.context.document.createElement("button")
	action.textContent = "Select to Remove"
	chip.addEventListener("click", () => {
		const popup = t.context.document.createElement("div")
		popup.append(action)
		t.context.document.body.append(popup)
	})
	row.append(chip)
	t.context.mountElement.append(row)
	t.is(await removeOwnReaction(row, t.context.window), "refused")
	t.true(chip.isConnected)
})

const HEART = "❤️"
const BADGES = {
	"text on the button": `<div role="button" class="chip">${HEART}</div>`,
	"nested text": `<div role="button" class="chip"><div><span>${HEART}</span></div></div>`,
	"skin tone and count": "<div role='button' class='chip'><span>👍🏽</span><span>2</span></div>",
	"an image": `<div role="button" class="chip"><img alt="${HEART}"></div>`,
	"a long label": `<div role="button" class="chip" aria-label="${HEART} reaction from someone with a rather long display name, press to see everyone who reacted"><span>${HEART}</span></div>`,
	"a label inside": `<div role="button" class="chip"><span aria-label="1 reaction"><img alt="${HEART}"></span></div>`,
}
const LISTS = {
	"a plain entry": "<div role='dialog'><div role='button' class='entry'>Select to remove</div></div>",
	"a nested entry": "<div role='dialog'><div role='button' class='entry'><div><span>me</span><span>Select to remove</span></div></div></div>",
	"an entry with no role": "<div role='dialog'><div class='entry' tabindex='0'><span>me</span><span>Select to remove</span></div></div>",
	"no dialog role": "<div><div class='entry' tabindex='0'><span>me</span><span>Select to remove</span></div></div>",
	"only someone else": "<div role='dialog'><div role='button' class='entry'><span>Alex</span></div></div>",
}

for (const [badge, badgeHtml] of Object.entries(BADGES)) {
	for (const [list, listHtml] of Object.entries(LISTS)) {
		test(`a badge with ${badge} and a list with ${list}`, async t => {
			const { document } = t.context
			const row = document.createElement("div")
			row.innerHTML = `<span>Their message</span>${badgeHtml}`
			t.context.mountElement.append(row)
			const chip = row.querySelector(".chip")
			let entryClicks = 0
			chip.addEventListener("click", () => {
				const popup = document.createElement("div")
				popup.innerHTML = listHtml
				popup.querySelector(".entry").addEventListener("click", () => {
					entryClicks++
					chip.remove()
					popup.remove()
				})
				document.body.append(popup)
			})
			const own = list !== "only someone else"
			t.is(await removeOwnReaction(row, t.context.window), own ? "removed" : "others")
			t.is(entryClicks, own ? 1 : 0)
		})
	}
}

test("a React handler that throws is followed by a real click", async t => {
	const { row, chip } = incomingRow(t.context.document, "1 reaction")
	chip.__reactProps$idmu = {
		onClick() {
			throw new Error("needs a real event")
		},
	}
	chip.addEventListener("click", () => {
		const popup = t.context.document.createElement("div")
		popup.innerHTML = "<button>Select to remove</button>"
		popup.firstChild.addEventListener("click", () => chip.remove())
		t.context.document.body.append(popup)
	})
	t.context.mountElement.append(row)
	t.is(await removeOwnReaction(row, t.context.window), "removed")
})

test("a badge that is only redrawn does not count as removed", async t => {
	const { row, chip } = incomingRow(t.context.document, "1 reaction")
	chip.addEventListener("click", () => chip.replaceWith(chip.cloneNode(true)))
	t.context.mountElement.append(row)
	t.is(await removeOwnReaction(row, t.context.window), "missed")
})

test("a message with the same words is never pressed", async t => {
	const { row, chip } = incomingRow(t.context.document, "1 reaction")
	const reply = t.context.document.createElement("div")
	reply.innerHTML = "<div tabindex='0'>Select to remove</div>"
	reply.addEventListener("click", () => t.fail("pressed a message"))
	chip.addEventListener("click", () => row.parentElement.append(reply))
	t.context.mountElement.append(row)
	t.is(await removeOwnReaction(row, t.context.window), "missed")
})

for (const button of [
	`<div role="button"><span style="font-size: 40px">${HEART}</span></div>`,
	`<div role="button" aria-label="Play emoji pong">${HEART}</div>`,
]) {
	test(`an emoji message that starts a game is not a badge: ${button}`, async t => {
		const row = t.context.document.createElement("div")
		row.innerHTML = button
		row.firstChild.addEventListener("click", () => t.fail("started the game"))
		t.context.mountElement.append(row)
		t.is(await removeOwnReaction(row, t.context.window), "none")
		// The badge on that message still works.
		row.insertAdjacentHTML("beforeend", `<div role="button" class="chip">${HEART}</div>`)
		const chip = row.querySelector(".chip")
		chip.addEventListener("click", () => chip.remove())
		t.is(await removeOwnReaction(row, t.context.window), "removed")
	})
}
