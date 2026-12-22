/** @module remove-reactions-strategy Clear the viewer's reactions on incoming messages */

/* eslint-disable-next-line no-unused-vars */
import IDMU from "../../idmu/idmu.js"
import { UnsendStrategy } from "../unsend-strategy.js"
import { rowMarkerSignature, stampRowMarker } from "./dom-lookup.js"
import { restoreCollapsedUnavailable } from "./page-scroll.js"
import { pauseIncomingHide, resumeIncomingHide, revealIncomingRow } from "./hide-incoming.js"
import { noteAction, remainingGapMs, waitFor } from "./pace.js"
import { awaitsDate, hasRangeStart, isPastRange, passesDateFilter } from "./run-filters.js"
import { messageTime } from "./message-time.js"
import { listIncomingRows, removeOwnReaction, revealsReaction } from "./reaction-lookup.js"
import { outcomeLine, threadRoot, walkThread } from "./thread-walk.js"

const MAX_TRIES = 3
const MAX_REFUSALS_IN_A_ROW = 6

/**
 * Clears reactions on the rows already in view, then scrolls one page toward older messages.
 * The next history page is fetched only when that older edge is reached.
 */
class RemoveReactionsStrategy extends UnsendStrategy {

	/**
	 * @param {IDMU} idmu
	 */
	constructor(idmu) {
		super(idmu)
		this._undated = new Set()
		this._removedCount = 0
		this._skippedCount = 0
		this._refusedCount = 0
		this._missedCount = 0
		this._keptCount = 0
		this._running = false
		this._abortController = null
		this._hold = { isPaused() { return false }, gate() { return Promise.resolve() } }
		this._actionAbort = null
		this._skip = false
		this._refusedInARow = 0
		this._failed = new WeakMap()
	}

	/**
	 * @param {{ isPaused: () => boolean, gate: (signal?: AbortSignal) => Promise<void> }} hold
	 */
	setHold(hold) {
		this._hold = hold
	}

	/**
	 * Does nothing between reactions. A skip saved for later would drop a reaction nobody chose.
	 */
	skipCurrent() {
		if (this._actionAbort) {
			this._skip = true
			this._actionAbort.abort("skip")
		}
	}

	/**
	 * @returns {boolean}
	 */
	isRunning() {
		return this._running && this._abortController && this._abortController.signal.aborted === false
	}

	stop() {
		console.debug("RemoveReactionsStrategy stop")
		restoreCollapsedUnavailable(this.idmu.window)
		this.idmu.setStatusText("Stopping...")
		if (this._abortController) {
			this._abortController.abort("RemoveReactionsStrategy stopped")
		}
	}

	/**
	 * Share one abort controller with the unsend pass.
	 * @param {AbortController} abortController
	 */
	beginShared(abortController) {
		this._abortController = abortController
		this.#clearCounts()
		this._running = true
		this.#clearReactionMarkers()
	}

	#clearCounts() {
		this._removedCount = 0
		this._skippedCount = 0
		this._refusedCount = 0
		this._missedCount = 0
		this._keptCount = 0
		this._othersCount = 0
		this._refusedInARow = 0
		this._failed = new WeakMap()
		this._skip = false
	}

	/**
	 * Remove reactions on the messages currently on screen.
	 * @param {boolean} [isLastPage] No older page is left, so an undated message stays undated
	 * @returns {Promise<boolean>} True when a reaction was removed
	 */
	processViewport(isLastPage = false) {
		const signal = this._abortController && this._abortController.signal
		if (!signal || signal.aborted) return Promise.resolve(false)
		return this.#removeVisible(signal, isLastPage)
	}

	/**
	 * Rows the last pass left because their date is not loaded, and still is not.
	 * @returns {Element[]}
	 */
	waitingRows() {
		return [...this._undated].filter(row => row.isConnected && awaitsDate(row, this.idmu.window))
	}

	/**
	 * Instagram turned down several removals in a row. Clicking on makes a block last longer.
	 * @returns {boolean}
	 */
	isRefused() {
		return this._refusedInARow >= MAX_REFUSALS_IN_A_ROW
	}

	/**
	 * @returns {string}
	 */
	endShared() {
		this._running = false
		return this.#tally()
	}

	reset() {
		this.#clearCounts()
		this.idmu.setStatusText("Ready")
	}

	/**
	 * @returns {Promise<void>}
	 */
	async run() {
		console.debug("RemoveReactionsStrategy.run()")
		this.#clearCounts()
		this._running = true
		this._abortController = new AbortController()
		this.#clearReactionMarkers()
		const signal = this._abortController.signal
		try {
			this.idmu.loadUIPI()
			const outcome = await this.#progressive(signal)
			this.idmu.setStatusText(`${outcomeLine(signal.aborted ? "aborted" : outcome)} ${this.#tally()}`)
		} catch (error) {
			console.error(error)
			this.idmu.setStatusText(`Errored. ${this.#tally()}`)
		} finally {
			restoreCollapsedUnavailable(this.idmu.window)
			this._running = false
		}
	}

	/**
	 * @returns {string}
	 */
	#tally() {
		const parts = [
			`${this._removedCount} removed`,
			`${this._skippedCount} skipped`,
			`${this._refusedCount} refused`,
		]
		if (this._missedCount > 0) {
			parts.push(`${this._missedCount} missed`)
		}
		if (this._keptCount > 0) {
			parts.push(`${this._keptCount} kept`)
		}
		if (this._othersCount > 0) {
			parts.push(`${this._othersCount} not yours`)
		}
		return parts.join(", ")
	}

	/**
	 * @param {AbortSignal} signal
	 * @returns {Promise<string>}
	 */
	#progressive(signal) {
		return walkThread({
			idmu: this.idmu,
			signal,
			hold: this._hold,
			visit: (isLastPage) => this.#removeVisible(signal, isLastPage),
			stopReason: () => this.isRefused() ? "refused" : (isPastRange(threadRoot(this.idmu), this.idmu.window) ? "range" : ""),
			waiting: () => this.waitingRows(),
			fromNewest: hasRangeStart(this.idmu.window),
			onPage: (page) => {
				const line = page === "fetched" ? "Loaded one older page" : "Scrolling older messages"
				this.idmu.setStatusText(`${line}... (${this.#tally()})`)
			},
		})
	}

	#clearReactionMarkers() {
		this.idmu.window.document.querySelectorAll("[data-idmu-reaction-done], [data-idmu-reaction-refused]").forEach(el => {
			el.removeAttribute("data-idmu-reaction-done")
			el.removeAttribute("data-idmu-reaction-refused")
		})
	}

	/**
	 * @param {Element} row
	 */
	#finishRow(row) {
		row.setAttribute("data-idmu-reaction-done", "")
		stampRowMarker(row)
	}

	/**
	 * @param {AbortSignal} signal
	 * @param {boolean} isLastPage
	 * @returns {Promise<boolean>}
	 */
	async #removeVisible(signal, isLastPage) {
		const root = threadRoot(this.idmu)
		if (!root) {
			return false
		}
		const view = this.idmu.window
		const undated = this._undated = new Set()
		let removedAny = false
		pauseIncomingHide()
		try {
			while (signal.aborted === false && !this.isRefused()) {
				await this._hold.gate(signal)
				if (signal.aborted) {
					break
				}
				const row = listIncomingRows(root, view).find(candidate => !undated.has(candidate))
				if (!row) {
					break
				}
				// Most messages have no reaction. They need no click, no wait, and no retry.
				if (!await revealsReaction(row)) {
					this.#finishRow(row)
					continue
				}
				if (!isLastPage && awaitsDate(row, view)) {
					undated.add(row)
					continue
				}
				if (!passesDateFilter(row, view)) {
					this.#finishRow(row)
					this._keptCount++
					this.idmu.setStatusText(messageTime(row) ? `Left by the date. ${this.#tally()}` : `Left. No readable date. ${this.#tally()}`)
					continue
				}
				const hideAgain = revealIncomingRow(row)
				try {
					removedAny = await this.#clearRow(row, view, signal) || removedAny
				} finally {
					hideAgain()
				}
			}
		} finally {
			resumeIncomingHide(view)
		}
		return removedAny
	}

	/**
	 * @param {Element} row
	 * @param {Window} view
	 * @param {AbortSignal} signal
	 * @returns {Promise<boolean>} True when the reaction is gone
	 */
	async #clearRow(row, view, signal) {
		const action = new AbortController()
		const onRun = () => action.abort("run")
		signal.addEventListener("abort", onRun)
		this._actionAbort = action
		try {
			const waitMs = remainingGapMs(view)
			if (waitMs > 0) {
				this.idmu.setStatusText(`Waiting ${(waitMs / 1000).toFixed(1)}s... (${this.#tally()})`)
				await waitFor(waitMs, action.signal, this._hold)
			}
			let outcome = "missed"
			if (!action.signal.aborted) {
				this.idmu.setStatusText(`Removing reactions... (${this.#tally()})`)
				outcome = await removeOwnReaction(row, view, action.signal)
				noteAction(view)
			}
			if (outcome === "removed") {
				this.#finishRow(row)
				this._removedCount++
				this._refusedInARow = 0
				this.idmu.setStatusText(`Reaction removed. ${this.#tally()}`)
				return true
			}
			if (signal.aborted) {
				return false
			}
			if (this._skip) {
				this.#finishRow(row)
				this._skippedCount++
				this.idmu.setStatusText(`Skipped. ${this.#tally()}`)
			} else if (outcome === "none" || outcome === "others") {
				this.#finishRow(row)
				this._othersCount += outcome === "others" ? 1 : 0
			} else if (outcome === "refused") {
				row.setAttribute("data-idmu-reaction-refused", "")
				this.#finishRow(row)
				this._refusedCount++
				this._refusedInARow++
				this.idmu.setStatusText(`Instagram kept that reaction. ${this.#tally()}`)
			} else {
				await this.#retryLater(row, signal)
			}
			return false
		} finally {
			this._skip = false
			signal.removeEventListener("abort", onRun)
			this._actionAbort = null
		}
	}

	/**
	 * @param {Element} row
	 * @param {AbortSignal} signal
	 */
	async #retryLater(row, signal) {
		const signature = rowMarkerSignature(row)
		const last = this._failed.get(row)
		const tries = last && last.signature === signature ? last.tries + 1 : 1
		this._failed.set(row, { signature, tries })
		if (tries < MAX_TRIES) {
			this.idmu.setStatusText(`Couldn't open that reaction. Trying again (${tries}/${MAX_TRIES}). ${this.#tally()}`)
			await waitFor(600, signal, this._hold)
			return
		}
		this.#finishRow(row)
		this._missedCount++
		this.idmu.setStatusText(`Couldn't open that reaction. ${this.#tally()}`)
	}

}

export { RemoveReactionsStrategy }
