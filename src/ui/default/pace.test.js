import { test } from "../../../test/setup.js"
import { clampPace, clearPaceHold, createHold, effectivePace, holdPace, humanGapMs, paceLabel, readPace, waitFor, writePace } from "./pace.js"

test("slow pace waits longer than fast", t => {
	const steady = () => 0.5
	t.true(humanGapMs(1, steady) > humanGapMs(3, steady))
	t.true(humanGapMs(3, steady) > humanGapMs(5, steady))
})

test("pace level is stored", t => {
	t.is(readPace(t.context.window), 3)
	t.is(paceLabel(3), "Normal")
	writePace(t.context.window, 1)
	t.is(readPace(t.context.window), 1)
	t.is(paceLabel(1), "Slow")
	writePace(t.context.window, 99)
	t.is(readPace(t.context.window), 5)
	t.is(clampPace("nope"), 3)
})

test("a rate-limit hold does not overwrite the saved pace", t => {
	writePace(t.context.window, 4)
	t.is(holdPace(t.context.window, 3), 3)
	t.is(effectivePace(t.context.window), 3)
	t.is(readPace(t.context.window), 4)
	clearPaceHold(t.context.window)
	t.is(effectivePace(t.context.window), 4)
})

test("hold gate waits until resume", async t => {
	const hold = createHold()
	hold.pause()
	let open = true
	const pending = hold.gate().then(() => {
		open = false
	})
	await Promise.resolve()
	t.true(open)
	t.true(hold.isPaused())
	hold.resume()
	await pending
	t.false(open)
	t.false(hold.isPaused())
})

test("waitFor ends when the run is stopped", async t => {
	const controller = new AbortController()
	const pending = waitFor(60_000, controller.signal)
	controller.abort()
	await pending
	t.pass()
})
