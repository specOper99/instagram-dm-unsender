import { test } from "../../../test/setup.js"
import { createMessagesWrapperElement } from "../../../test/fake-ui.js"
import { RemoveReactionsStrategy } from "./remove-reactions-strategy.js"
import { findMessagesWrapper } from "./dom-lookup.js"
import IDMU from "../../idmu/idmu.js"

test("RemoveReactionsStrategy removes the viewer's reaction on an incoming row", async t => {
	t.context.mountElement.append(createMessagesWrapperElement(t.context.document))
	const statuses = []
	const idmu = new IDMU(t.context.window, (text) => {
		statuses.push(text)
	})
	idmu.loadUIPI()
	const wrapper = findMessagesWrapper(t.context.window)
	for (let i = 0; i < 4; i++) {
		const filler = t.context.document.createElement("div")
		filler.textContent = `Other ${i}`
		wrapper.append(filler)
	}
	const row = t.context.document.createElement("div")
	row.textContent = "Their message"
	row.getBoundingClientRect = () => ({ y: 20, height: 48, width: 240, top: 20, bottom: 68, left: 0, right: 240, x: 0 })
	const chip = t.context.document.createElement("div")
	chip.setAttribute("role", "button")
	chip.setAttribute("aria-label", "Remove ❤️ reaction")
	chip.textContent = "❤️"
	let clicks = 0
	chip.addEventListener("click", () => {
		clicks++
		chip.remove()
	})
	row.append(chip)
	wrapper.append(row)

	const strategy = new RemoveReactionsStrategy(idmu)
	await strategy.run()
	t.is(clicks, 1)
	t.is(strategy._removedCount, 1)
	t.true(statuses.at(-1).includes("1 removed"))
})

test("RemoveReactionsStrategy clears reaction markers from the previous run", async t => {
	t.context.mountElement.append(createMessagesWrapperElement(t.context.document))
	const idmu = new IDMU(t.context.window, () => {})
	idmu.loadUIPI()
	const row = t.context.document.createElement("div")
	row.setAttribute("data-idmu-reaction-done", "")
	row.setAttribute("data-idmu-reaction-refused", "")
	t.context.document.body.append(row)
	const strategy = new RemoveReactionsStrategy(idmu)
	await strategy.run()
	t.false(row.hasAttribute("data-idmu-reaction-done"))
	t.false(row.hasAttribute("data-idmu-reaction-refused"))
})
