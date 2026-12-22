import { test } from "../../../test/setup.js"
import { runInterleaved } from "./combined-run.js"
import { createHold } from "./pace.js"

/**
 * @param {Document} document
 * @returns {HTMLDivElement}
 */
function scroller(document) {
	const root = document.createElement("div")
	Object.defineProperty(root, "scrollHeight", { value: 1000, configurable: true })
	Object.defineProperty(root, "clientHeight", { value: 500, configurable: true })
	let top = 0
	Object.defineProperty(root, "scrollTop", {
		get() { return top },
		set(value) { top = value },
	})
	root.append(document.createElement("div"))
	return root
}

test("reactions and unsend share each loaded page", async t => {
	const root = scroller(t.context.document)
	const order = []
	const reactions = {
		beginShared() {},
		processViewport() {
			order.push("reactions")
			return Promise.resolve()
		},
		endShared: () => "1 removed, 0 skipped, 0 refused",
	}
	const unsend = {
		beginShared() {},
		processViewport() {
			order.push("messages")
			return Promise.resolve()
		},
		endShared: () => "1 unsent, 0 skipped, 0 refused",
	}
	let status = ""
	const idmu = {
		window: t.context.window,
		loadUIPI() {},
		uipi: { ui: { identifier: { uiMessagesWrapper: { root } } } },
		fetchAndRenderThreadNextMessagePage: () => Promise.resolve(true),
		setStatusText(text) { status = text },
	}
	await runInterleaved(idmu, unsend, reactions, createHold())
	t.true(order.length >= 2)
	t.is(order[0], "reactions")
	t.is(order[1], "messages")
	for (let i = 0; i < order.length; i += 2) {
		t.is(order[i], "reactions")
		t.is(order[i + 1], "messages")
	}
	t.is(status, "Done. Reactions: 1 removed, 0 skipped, 0 refused. Messages: 1 unsent, 0 skipped, 0 refused.")
})
