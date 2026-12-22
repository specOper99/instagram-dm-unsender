import { test } from "../../../test/setup.js"
import { createHold } from "./pace.js"
import { DefaultStrategy } from "./unsend-strategy.js"
import { RemoveReactionsStrategy } from "./remove-reactions-strategy.js"
import { writeKeepNewest } from "./run-filters.js"
import { walkThread } from "./thread-walk.js"

/**
 * A reversed thread with its own geometry: row 0 is the newest, 50px each, 500px pane.
 */
function thread(t, count) {
	const { document, window } = t.context
	Object.defineProperty(window, "innerHeight", { configurable: true, value: 500 })
	const root = document.createElement("div")
	root.style.flexDirection = "column-reverse"
	root.style.overflowY = "auto"
	const list = document.createElement("div")
	root.append(list)
	document.body.append(root)
	let top = 0
	const height = () => list.childElementCount * 50
	Object.defineProperty(root, "clientHeight", { value: 500 })
	Object.defineProperty(root, "scrollHeight", { get: () => Math.max(500, height()) })
	Object.defineProperty(root, "scrollTop", { get: () => top, set(value) { top = Math.min(0, Math.max(value, 500 - root.scrollHeight)) } })
	root.getBoundingClientRect = () => ({ top: 0, bottom: 500, y: 0, height: 500, width: 400, left: 0, right: 400 })
	list.getBoundingClientRect = () => ({ top: 0, height: height(), width: 400 })
	const add = (text) => {
		const row = document.createElement("div")
		row.innerHTML = `<div style="justify-content: flex-end"><span>${text}</span></div>`
		// DOM order is oldest first, as in a list that only the scroller reverses.
		list.prepend(row)
		row.getBoundingClientRect = () => {
			const fromNewest = list.childElementCount - 1 - [...list.children].indexOf(row)
			const y = 450 - fromNewest * 50 - top
			return { top: y, y, x: 0, height: 50, bottom: y + 50, left: 0, right: 400, width: 400 }
		}
		return row
	}
	const rows = Array.from({ length: count }, (_, index) => add(`message ${index}`))
	const statuses = []
	const idmu = {
		window,
		loadUIPI() {},
		uipi: { ui: { identifier: { uiMessagesWrapper: { root } } } },
		setStatusText(text) { statuses.push(text) },
	}
	return { root, list, rows, add, idmu, statuses }
}

const options = (idmu, visit, extra = {}) => ({ idmu, signal: new AbortController().signal, hold: createHold(), visit, ...extra })

test("a slow page of history is waited for", async t => {
	const { root, list, add, idmu } = thread(t, 12)
	const loader = t.context.document.createElement("div")
	loader.setAttribute("role", "progressbar")
	loader.getBoundingClientRect = () => ({ height: 20, width: 20 })
	root.append(loader)
	let polls = 0
	root.addEventListener("scroll", () => {
		polls++
		if (polls === 8) {
			add("older")
			add("oldest")
			loader.remove()
		}
	})
	const counts = []
	const outcome = await walkThread(options(idmu, () => {
		counts.push(list.childElementCount)
		return Promise.resolve(false)
	}))
	t.is(outcome, "done")
	t.is(counts.at(-1), 14)
})

test("a loader that never finishes is reported, not called done", async t => {
	const { root, idmu } = thread(t, 12)
	const loader = t.context.document.createElement("div")
	loader.setAttribute("role", "progressbar")
	loader.getBoundingClientRect = () => ({ height: 20, width: 20 })
	root.append(loader)
	t.is(await walkThread(options(idmu, () => Promise.resolve(false))), "stalled")
})

test("a run that Instagram keeps refusing stops", async t => {
	const { idmu } = thread(t, 12)
	let visits = 0
	const visit = () => Promise.resolve(Boolean(++visits))
	t.is(await walkThread(options(idmu, visit, { stopReason: () => visits >= 2 ? "refused" : "" })), "refused")
	t.is(visits, 2)
})

test("keep newest keeps the newest rows even when the thread is scrolled up", async t => {
	const { root, rows, idmu } = thread(t, 30)
	writeKeepNewest(t.context.window, 3)
	root.scrollTop = -600
	const strategy = new DefaultStrategy(idmu)
	const run = strategy.run()
	for (let i = 0; i < 400 && strategy._keptCount < 3; i++) {
		await new Promise(resolve => setTimeout(resolve, 0))
	}
	strategy.stop()
	await run
	t.deepEqual(rows.map((row, index) => row.hasAttribute("data-idmu-keep") ? index : -1).filter(index => index >= 0), [0, 1, 2])
})

test("skip between items drops nothing", t => {
	const { idmu } = thread(t, 1)
	for (const strategy of [new DefaultStrategy(idmu), new RemoveReactionsStrategy(idmu)]) {
		strategy.beginShared(new AbortController())
		strategy.skipCurrent()
		t.false(strategy._skip)
	}
})

test("messages without a reaction are passed without a wait or a miss", async t => {
	const { list, idmu, statuses } = thread(t, 0)
	for (let i = 0; i < 4; i++) {
		const row = t.context.document.createElement("div")
		row.textContent = `theirs ${i}`
		row.getBoundingClientRect = () => ({ top: i * 50, y: i * 50, x: 0, height: 50, bottom: i * 50 + 50, width: 400, left: 0, right: 400 })
		list.append(row)
	}
	const strategy = new RemoveReactionsStrategy(idmu)
	await strategy.run()
	t.is(strategy._missedCount, 0)
	t.false(statuses.some(status => /Waiting|Trying again/.test(status)))
	t.is(statuses.at(-1), "Done. 0 removed, 0 skipped, 0 refused")
})
