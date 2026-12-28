import { test } from "../../../../test/setup.js"
import OSD from "./osd.js"
import { createMessagesWrapperElement } from "../../../../test/fake-ui.js"
import IDMU from "../../../idmu/idmu.js"
import { DefaultStrategy } from "../../../ui/default/unsend-strategy.js"
import { mock } from "node:test"

test("userscript osd", t => {
	const ui = OSD.render(t.context.window)
	t.is(ui._document, t.context.document)
	t.is(ui._root, t.context.document.querySelector("#idmu-root"))
	t.is(ui._overlayElement, t.context.document.querySelector("#idmu-overlay"))
	t.is(ui._menuElement, t.context.document.querySelector("#idmu-menu"))
	t.is(ui._statusElement, t.context.document.querySelector("#idmu-status"))
	t.is(ui._unsendThreadMessagesButton, t.context.window.document.querySelector("#idmu-start"))
	t.true(ui._idmu instanceof IDMU)
	t.true(ui._strategy instanceof DefaultStrategy)
	t.pass()
})

test("userscript osd render", t => {
	OSD.render(t.context.window)
	t.is(t.context.window.document.querySelectorAll("#idmu-actions button").length, 3)
	t.is(t.context.window.document.querySelector("#idmu-start").textContent, "Start")
	t.is(t.context.window.document.querySelector("#idmu-stop").style.display, "none")
	t.is(t.context.window.document.querySelector("#idmu-skip").style.display, "none")
	t.is(t.context.window.document.querySelector("#idmu-count").textContent, "0 of yours on screen")
	t.true(t.context.window.document.querySelector("#idmu-run-messages input").checked)
	t.false(t.context.window.document.querySelector("#idmu-run-reactions input").checked)
	t.pass()
})

test("userscript osd unsend button", async t => {
	const ui = OSD.render(t.context.window)
	const messagesWrapperElement = createMessagesWrapperElement(t.context.document)
	const overlayElement = t.context.document.querySelector("#idmu-overlay")
	t.context.mountElement.append(messagesWrapperElement)
	const button = t.context.window.document.querySelector("#idmu-start")
	const stop = t.context.window.document.querySelector("#idmu-stop")
	let release
	ui._strategy.run = function() {
		this._running = true
		this._abortController = new t.context.window.AbortController()
		return new Promise(resolve => {
			release = () => {
				this._running = false
				resolve()
			}
		})
	}
	t.is(button.style.backgroundColor, "rgb(74, 93, 249)")
	t.is(button.textContent, "Start")
	t.is(overlayElement.style.display, "none")
	button.click()
	t.is(button.style.backgroundColor, "rgb(54, 54, 54)")
	t.is(button.textContent, "Pause")
	t.is(stop.style.display, "")
	t.is(overlayElement.style.display, "")
	stop.click()
	t.true(ui._strategy._abortController.signal.aborted)
	t.is(button.textContent, "Pause")
	t.is(overlayElement.style.display, "none")
	release()
	await new Promise(resolve => setTimeout(resolve, 0))
	t.is(button.textContent, "Start")
	t.is(overlayElement.style.display, "none")
	t.is(button.style.backgroundColor, "rgb(74, 93, 249)")
	t.is(stop.style.display, "none")
})

test("userscript stop does not start a second run", async t => {
	const ui = OSD.render(t.context.window)
	let runs = 0
	let release
	ui._strategy.run = function() {
		runs += 1
		this._running = true
		this._abortController = new t.context.window.AbortController()
		return new Promise(resolve => {
			release = () => {
				this._running = false
				resolve()
			}
		})
	}
	const button = t.context.window.document.querySelector("#idmu-start")
	button.click()
	t.context.window.document.querySelector("#idmu-stop").click()
	button.click()
	t.is(runs, 1)
	t.true(ui._strategy._abortController.signal.aborted)
	release()
	await new Promise(resolve => setTimeout(resolve, 0))
	t.is(button.textContent, "Start")
	t.is(ui._busy, false)
})

test("userscript pause keeps the run", t => {
	const ui = OSD.render(t.context.window)
	const button = t.context.window.document.querySelector("#idmu-start")
	button.click()
	mock.method(ui._strategy, "isRunning", () => true)
	ui._strategy._abortController = new t.context.window.AbortController()
	button.click()
	t.is(button.textContent, "Resume")
	t.true(ui._hold.isPaused())
	t.false(ui._strategy._abortController.signal.aborted)
	button.click()
	t.is(button.textContent, "Pause")
	t.false(ui._hold.isPaused())
})

test("userscript skip asks the running job to drop the current item", t => {
	const ui = OSD.render(t.context.window)
	let skipped = false
	ui._strategy.skipCurrent = () => {
		skipped = true
	}
	mock.method(ui._strategy, "isRunning", () => true)
	ui._strategy._abortController = new t.context.window.AbortController()
	t.context.window.document.querySelector("#idmu-skip").click()
	t.true(skipped)
})

test("userscript warns when the tab is in the background", t => {
	OSD.render(t.context.window)
	const warning = t.context.document.querySelector("#idmu-tab-warning")
	t.is(warning.style.display, "none")
	Object.defineProperty(t.context.document, "visibilityState", { configurable: true, get: () => "hidden" })
	t.context.document.dispatchEvent(new t.context.window.Event("visibilitychange"))
	t.is(warning.style.display, "")
	Object.defineProperty(t.context.document, "visibilityState", { configurable: true, get: () => "visible" })
	t.context.document.dispatchEvent(new t.context.window.Event("visibilitychange"))
	t.is(warning.style.display, "none")
})

test("userscript start runs the switches that are on", t => {
	const ui = OSD.render(t.context.window)
	const button = t.context.window.document.querySelector("#idmu-start")
	ui._messagesInput.checked = false
	ui._reactionsInput.checked = false
	button.click()
	t.is(button.textContent, "Start")
	t.is(t.context.document.querySelector("#idmu-status").textContent, "Turn on Messages, Reactions, or both.")
	ui._messagesInput.checked = true
	ui._reactionsInput.checked = true
	ui._messagesInput.dispatchEvent(new t.context.window.Event("change"))
	ui._reactionsInput.dispatchEvent(new t.context.window.Event("change"))
	t.is(t.context.window.localStorage.getItem("idmu-run-messages"), "1")
	t.is(t.context.window.localStorage.getItem("idmu-run-reactions"), "1")
})

test("userscript allows scripted Escape while unsending", t => {
	const ui = OSD.render(t.context.window)
	mock.method(ui._strategy, "isRunning", () => true)
	ui._strategy._abortController = new t.context.window.AbortController()
	const event = new t.context.window.KeyboardEvent("keydown", {
		key: "Escape",
		bubbles: true,
		cancelable: true,
	})

	t.context.document.dispatchEvent(event)
	t.false(event.defaultPrevented)
})

/**
 * A run that waits at a gate, like the real ones do between two messages.
 */
function gatedRun(t, ui) {
	const run = { steps: 0 }
	ui._strategy.run = async function() {
		this._running = true
		this._abortController = new t.context.window.AbortController()
		await new Promise(resolve => {
			run.finishStep = resolve
		})
		await ui._hold.gate(this._abortController.signal)
		run.steps += 1
		await new Promise(resolve => {
			run.end = resolve
		})
		this._running = false
	}
	return run
}

function isTypingBlocked(t) {
	const event = new t.context.window.KeyboardEvent("keydown", { key: "a", bubbles: true, cancelable: true })
	t.context.document.dispatchEvent(event)
	return event.defaultPrevented
}

const settle = () => new Promise(resolve => setTimeout(resolve, 0))

test("userscript gives the page back once a pause has taken effect", async t => {
	const ui = OSD.render(t.context.window)
	const run = gatedRun(t, ui)
	const cover = t.context.document.querySelector("#idmu-overlay")
	const status = t.context.document.querySelector("#idmu-status")
	const button = t.context.document.querySelector("#idmu-start")
	button.click()
	t.true(isTypingBlocked(t))
	button.click()
	t.true(isTypingBlocked(t), "the current message is not finished yet")
	t.is(cover.style.display, "")
	run.finishStep()
	await settle()
	t.regex(status.textContent, /^Paused/)
	t.is(cover.style.display, "none")
	t.false(isTypingBlocked(t))
	t.is(run.steps, 0)
	button.click()
	t.is(cover.style.display, "")
	t.true(isTypingBlocked(t))
	await settle()
	t.is(run.steps, 1)
	run.end()
	await settle()
	t.is(cover.style.display, "none")
	t.false(isTypingBlocked(t))
})

test("userscript gives the page back at once when stopped", async t => {
	const ui = OSD.render(t.context.window)
	const run = gatedRun(t, ui)
	t.context.document.querySelector("#idmu-start").click()
	t.true(isTypingBlocked(t))
	t.context.document.querySelector("#idmu-stop").click()
	t.is(t.context.document.querySelector("#idmu-overlay").style.display, "none")
	t.false(isTypingBlocked(t))
	run.finishStep()
	await settle()
	run.end()
})

test("userscript gives the page back when a run fails", async t => {
	const ui = OSD.render(t.context.window)
	ui._strategy.run = () => Promise.reject(new Error("broken"))
	t.context.document.querySelector("#idmu-start").click()
	await settle()
	t.is(t.context.document.querySelector("#idmu-overlay").style.display, "none")
	t.false(isTypingBlocked(t))
})

test("userscript does not resume into an unsend window that someone opened", async t => {
	const ui = OSD.render(t.context.window)
	const run = gatedRun(t, ui)
	const button = t.context.document.querySelector("#idmu-start")
	button.click()
	button.click()
	run.finishStep()
	await settle()
	const dialog = t.context.document.createElement("div")
	dialog.setAttribute("role", "dialog")
	dialog.innerHTML = "<button>Unsend</button><button>Cancel</button>"
	t.context.document.body.append(dialog)
	button.click()
	t.is(button.textContent, "Resume")
	t.true(ui._hold.isPaused())
	dialog.remove()
	button.click()
	t.is(button.textContent, "Pause")
	t.false(ui._hold.isPaused())
	await settle()
	run.end()
})

test("userscript hides the unsender outside a thread", t => {
	const ui = OSD.render(t.context.window)
	t.is(ui.root.style.display, "none")
})

test("userscript shows the unsender on a thread", t => {
	t.context.window.history.pushState({}, "", "/direct/t/42")
	const ui = OSD.render(t.context.window)
	t.is(ui.root.style.display, "")
})

test("userscript reveals the unsender when the thread url changes", t => {
	const ui = OSD.render(t.context.window)
	t.is(ui.root.style.display, "none")
	t.context.window.history.pushState({}, "", "/direct/t/42")
	t.is(ui.root.style.display, "")
	t.context.window.history.pushState({}, "", "/")
	t.is(ui.root.style.display, "none")
})

test("userscript speed control", t => {
	const ui = OSD.render(t.context.window)
	const input = ui.root.querySelector("#idmu-pace")
	t.is(input.type, "range")
	t.is(input.value, "3")
	t.is(ui.root.querySelector(".idmu-pace-value").textContent, "Normal")
	input.value = "1"
	input.dispatchEvent(new t.context.window.Event("input"))
	t.is(t.context.window.localStorage.getItem("idmu-pace"), "1")
	t.is(ui.root.querySelector(".idmu-pace-value").textContent, "Slow")
})

test("userscript hide-their-messages checkbox", t => {
	const ui = OSD.render(t.context.window)
	const checkbox = ui.root.querySelector("#idmu-hide-incoming input")
	t.is(checkbox.type, "checkbox")
	t.true(checkbox.closest("label").classList.contains("idmu-switch"))
	t.false(checkbox.checked)
	checkbox.checked = true
	checkbox.dispatchEvent(new t.context.window.Event("change"))
	t.is(t.context.window.localStorage.getItem("idmu-hide-incoming"), "1")
	checkbox.checked = false
	checkbox.dispatchEvent(new t.context.window.Event("change"))
	t.is(t.context.window.localStorage.getItem("idmu-hide-incoming"), "0")
})

test("userscript keep, date, ping, and chat name", t => {
	t.context.window.history.pushState({}, "", "/direct/t/7")
	const list = t.context.document.createElement("div")
	list.setAttribute("aria-label", "Conversation with Nora")
	t.context.document.body.append(list)
	const ui = OSD.render(t.context.window)
	t.is(ui.root.querySelector("#idmu-thread").textContent, "Nora")
	t.is(ui.root.querySelector("#idmu-keep-newest").value, "0")
	t.is(ui.root.querySelector("#idmu-date-to").value, "")
	t.true(ui.root.querySelector("#idmu-ping input").checked)
	const keep = ui.root.querySelector("#idmu-keep-newest")
	keep.value = "5"
	keep.dispatchEvent(new t.context.window.Event("change"))
	t.is(t.context.window.localStorage.getItem("idmu-keep-newest"), "5")
	const date = ui.root.querySelector("#idmu-date-to")
	date.value = "2026-10-31"
	date.dispatchEvent(new t.context.window.Event("change"))
	t.is(t.context.window.localStorage.getItem("idmu-older-than"), "2026-11-01")
	const ping = ui.root.querySelector("#idmu-ping input")
	ping.checked = false
	ping.dispatchEvent(new t.context.window.Event("change"))
	t.is(t.context.window.localStorage.getItem("idmu-ping"), "0")
})

test("userscript rate limit slows the slider for the run only", async t => {
	const ui = OSD.render(t.context.window)
	t.context.window.dispatchEvent(new t.context.window.CustomEvent("idmu-pace-hold", { detail: 2 }))
	const input = ui.root.querySelector("#idmu-pace")
	t.is(input.value, "2")
	t.is(ui.root.querySelector(".idmu-pace-value").textContent, "Relaxed")
	t.is(t.context.window.localStorage.getItem("idmu-pace"), null)
	let release
	ui._strategy.run = function() {
		this._running = true
		this._abortController = new t.context.window.AbortController()
		return new Promise(resolve => {
			release = () => {
				this._running = false
				resolve()
			}
		})
	}
	const button = t.context.window.document.querySelector("#idmu-start")
	button.click()
	t.context.window.document.querySelector("#idmu-stop").click()
	t.is(input.value, "2")
	release()
	await new Promise(resolve => setTimeout(resolve, 0))
	t.is(input.value, "3")
	t.is(ui.root.querySelector(".idmu-pace-value").textContent, "Normal")
	t.is(t.context.window.localStorage.getItem("idmu-pace"), null)
})

test("userscript pings on a finished status", t => {
	let created = 0
	class FakeAudio {
		constructor() {
			created++
		}
		get currentTime() {
			return 0
		}
		createOscillator() {
			return { frequency: { value: 0 }, connect() {}, start() {}, stop() {} }
		}
		createGain() {
			return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} }
		}
	}
	t.context.window.AudioContext = FakeAudio
	const ui = OSD.render(t.context.window)
	ui.onStatusText("Done. 1 unsent, 0 skipped, 0 refused.")
	t.is(created, 1)
	ui._suppressPing = true
	ui.onStatusText("Done. 2 unsent, 0 skipped, 0 refused.")
	t.is(created, 1)
	ui._suppressPing = false
	ui._pingInput.checked = false
	ui.onStatusText("Aborted. 0 unsent, 0 skipped, 0 refused.")
	t.is(created, 1)
})

test("userscript runs reactions and unsend on the same page", async t => {
	const ui = OSD.render(t.context.window)
	const order = []
	const root = t.context.document.createElement("div")
	Object.defineProperty(root, "scrollHeight", { value: 1000, configurable: true })
	Object.defineProperty(root, "clientHeight", { value: 500, configurable: true })
	let top = 0
	Object.defineProperty(root, "scrollTop", {
		get() { return top },
		set(value) { top = value },
	})
	root.append(t.context.document.createElement("div"))
	ui._messagesInput.checked = true
	ui._reactionsInput.checked = true
	ui._idmu.loadUIPI = () => {
		ui._idmu.uipi = { ui: { identifier: { uiMessagesWrapper: { root } } } }
	}
	ui._idmu.fetchAndRenderThreadNextMessagePage = () => Promise.resolve(true)
	ui._strategy.processViewport = () => {
		order.push("messages")
		return Promise.resolve()
	}
	ui._reactionStrategy.processViewport = () => {
		order.push("reactions")
		return Promise.resolve()
	}
	t.context.window.document.querySelector("#idmu-start").click()
	for (let i = 0; i < 40 && order.length < 2; i++) {
		await new Promise(resolve => setTimeout(resolve, 0))
	}
	t.is(order[0], "reactions")
	t.is(order[1], "messages")
})

test("userscript status", t => {
	const ui = OSD.render(t.context.window)
	t.is(t.context.document.querySelector("#idmu-status").textContent, "Ready")
	ui.onStatusText("test")
	t.is(t.context.document.querySelector("#idmu-status").textContent, "test")
})

test("userscript stops the run when another chat opens", t => {
	t.context.window.history.pushState({}, "", "/direct/t/1/")
	const ui = OSD.render(t.context.window)
	ui._strategy.run = function() {
		this._running = true
		this._abortController = new t.context.window.AbortController()
		return new Promise(() => {})
	}
	t.context.window.document.querySelector("#idmu-start").click()
	t.context.window.history.pushState({}, "", "/direct/t/1")
	t.false(ui._strategy._abortController.signal.aborted)
	t.context.window.history.pushState({}, "", "/direct/t/2/")
	t.true(ui._strategy._abortController.signal.aborted)
})

test("userscript filters are saved, counted, and cleared", t => {
	const { window } = t.context
	window.localStorage.setItem("idmu-older-than", "2026-11-01")
	const ui = OSD.render(window)
	const field = (id) => ui.root.querySelector(`#${id}`)
	const edit = (id, value, type = "input") => {
		field(id).value = value
		field(id).dispatchEvent(new window.Event(type))
	}
	const summary = ui.root.querySelector("#idmu-filters summary")
	// A date saved by the old "Older than" field still leaves November alone.
	t.is(field("idmu-date-to").value, "2026-10-31")
	t.is(field("idmu-date-preset").value, "custom")
	t.is(summary.textContent, "Filters (1 on)")
	t.true(field("idmu-filters").open)
	edit("idmu-date-from", "0002-10-01")
	t.is(field("idmu-date-from").value, "0002-10-01")
	edit("idmu-date-from", "2026-10-01")
	t.is(window.localStorage.getItem("idmu-date-from"), "2026-10-01")
	edit("idmu-except-words", "address")
	edit("idmu-kind", "text", "change")
	edit("idmu-limit", "20")
	t.is(summary.textContent, "Filters (4 on)")
	edit("idmu-date-preset", "week", "change")
	t.is(field("idmu-date-to").value, "")
	t.not(field("idmu-date-from").value, "2026-10-01")
	t.is(field("idmu-date-preset").value, "week")
	field("idmu-clear-filters").click()
	t.is(summary.textContent, "Filters")
	t.is(field("idmu-date-preset").value, "any")
	t.is(field("idmu-except-words").value, "")
	t.is(window.localStorage.getItem("idmu-older-than"), null)
})

test("userscript does not start with dates the wrong way round", t => {
	const { window } = t.context
	window.localStorage.setItem("idmu-date-from", "2026-11-05")
	window.localStorage.setItem("idmu-older-than", "2026-11-02")
	const ui = OSD.render(window)
	ui.root.querySelector("#idmu-start").click()
	t.is(ui.root.querySelector("#idmu-start").textContent, "Start")
	t.regex(ui.statusElement.textContent, /From date is after/)
})
