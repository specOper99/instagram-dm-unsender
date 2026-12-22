/** @module combined-run Run reactions and unsend on the same loaded page. */

import { restoreCollapsedUnavailable } from "./page-scroll.js"
import { settleHiddenIncoming } from "./hide-incoming.js"
import { isPastRange } from "./run-filters.js"
import { outcomeLine, threadRoot, walkThread } from "./thread-walk.js"

/**
 * Instagram virtualizes the thread. A full reaction walk ends on the oldest page, and a column-reverse list often keeps scrollTop at 0 there, so a second unsend walk thinks it is already on the newest messages and never returns.
 * Do both jobs on the rows that are mounted, then load one older page.
 * @param {import("../../idmu/idmu.js").default} idmu
 * @param {import("./unsend-strategy.js").DefaultStrategy} unsend
 * @param {import("./remove-reactions-strategy.js").RemoveReactionsStrategy} reactions
 * @param {{ gate: function(AbortSignal): Promise<void>, isPaused: function(): boolean }} hold
 * @returns {Promise<void>}
 */
export async function runInterleaved(idmu, unsend, reactions, hold) {
	const abort = new AbortController()
	reactions.beginShared(abort)
	unsend.beginShared(abort)
	const view = idmu.window
	const refused = () => Boolean(unsend.isRefused?.() || reactions.isRefused?.())
	let prefix = "Errored. See the console for more information."
	try {
		idmu.loadUIPI()
		const outcome = await walkThread({
			idmu,
			signal: abort.signal,
			hold,
			// The message limit does not end this run. Reactions carry on to the oldest message.
			stopReason: () => refused() ? "refused" : (isPastRange(threadRoot(idmu), view) ? "range" : ""),
			waiting: () => [...(unsend.waitingRows?.() || []), ...(reactions.waitingRows?.() || [])],
			fromNewest: Boolean(unsend.startsAtNewest?.()),
			visit: async (isLastPage) => {
				const removed = await reactions.processViewport(isLastPage)
				if (abort.signal.aborted || refused()) {
					return false
				}
				const unsent = await unsend.processViewport(isLastPage)
				return Boolean(removed || unsent)
			},
			onPage: (page) => idmu.setStatusText(page === "fetched" ? "Loaded one older page..." : "Scrolling older messages..."),
		})
		prefix = outcomeLine(abort.signal.aborted ? "aborted" : outcome)
	} catch (exception) {
		console.error(exception)
	} finally {
		restoreCollapsedUnavailable(view)
		settleHiddenIncoming(view)
		idmu.setStatusText(`${prefix} Reactions: ${reactions.endShared()}. Messages: ${unsend.endShared()}.`)
	}
}
