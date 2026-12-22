/** @module unsend-strategy Various strategies for unsending messages */

/* eslint-disable-next-line no-unused-vars */
import IDMU from "../../idmu/idmu.js"
import { UnsendStrategy } from "../unsend-strategy.js"
import UIPIMessage from "../../uipi/uipi-message.js"
import { getFirstVisibleMessage, rowMarkerSignature, stampRowMarker } from "./dom-lookup.js"
import { messageTime } from "./message-time.js"
import { hideIncomingMessages, isHideIncomingEnabled, pauseIncomingHide, resumeIncomingHide, settleHiddenIncoming } from "./hide-incoming.js"
import { confirmWaitMs, effectivePace, holdPace, noteAction, paceLabel, remainingGapMs, waitFor } from "./pace.js"
import { rowKey } from "./row-content.js"
import { awaitsDate, decideUnsend, hasRangeStart, isPastRange, readKeepNewest, readMessageFilters } from "./run-filters.js"
import { restoreCollapsedUnavailable } from "./page-scroll.js"
import { outcomeLine, threadRoot, walkThread } from "./thread-walk.js"
import UIMessage from "./ui-message.js"

const MAX_REFUSALS_IN_A_ROW = 6
const KEPT_REASONS = {
	"keep-newest": "a newer message",
	"keep-date": "by the date",
	"keep-words": "by its words",
	"keep-kind": "by its type",
}

/**
 * Unsends the messages already on screen, then scrolls one page toward older ones.
 * The next page is fetched only when that older edge is reached.
 */
class DefaultStrategy extends UnsendStrategy {

	/**
	 * @param {IDMU} idmu
	 */
	constructor(idmu) {
		super(idmu)
		this._allPagesLoaded = false
		this._pagesLoadedCount = 0
		this._running = false
		this._abortController = null
		this._hold = { isPaused() { return false }, gate() { return Promise.resolve() } }
		this._actionAbort = null
		this.#clearCounts()
	}

	#clearCounts() {
		this._unsentCount = 0
		this._skippedCount = 0
		this._refusedCount = 0
		this._missedCount = 0
		this._keptCount = 0
		this._keptNewest = 0
		this._keptRows = new Map()
		this._undated = new Set()
		this._seenOwn = 0
		this._consecutiveFailures = 0
		this._refusedInARow = 0
		this._lastUnsendDate = null
		this._skip = false
	}

	/**
	 * @param {{ isPaused: () => boolean, gate: (signal?: AbortSignal) => Promise<void> }} hold
	 */
	setHold(hold) {
		this._hold = hold
	}

	/**
	 * Does nothing between messages. A skip saved for later would drop a message nobody chose.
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
		console.debug("DefaultStrategy stop")
		restoreCollapsedUnavailable(this.idmu.window)
		settleHiddenIncoming(this.idmu.window)
		this.idmu.setStatusText("Stopping...")
		if (this._abortController) {
			this._abortController.abort("DefaultStrategy stopped")
		}
	}

	/**
	 * Share one abort controller with the reaction pass.
	 * Both passes then walk the same loaded page.
	 * @param {AbortController} abortController
	 */
	beginShared(abortController) {
		this._abortController = abortController
		this.#clearCounts()
		this._running = true
		this.#clearIgnoreMarkers()
		this.#clearKeepMarkers()
	}

	/**
	 * Unsend the messages currently on screen.
	 * @param {boolean} [isLastPage] No older page is left, so an undated message stays undated
	 * @returns {Promise<boolean>} True when a message was handled
	 */
	processViewport(isLastPage = false) {
		const signal = this._abortController && this._abortController.signal
		if (!signal || signal.aborted) return Promise.resolve(false)
		return this.#unsendViewport(signal, isLastPage)
	}

	/**
	 * Instagram turned down several messages in a row. Clicking on makes a block last longer.
	 * @returns {boolean}
	 */
	isRefused() {
		return this._refusedInARow >= MAX_REFUSALS_IN_A_ROW
	}

	/**
	 * @returns {boolean}
	 */
	isAtLimit() {
		const { limit } = readMessageFilters(this.idmu.window)
		return limit > 0 && this._unsentCount >= limit
	}

	/**
	 * Messages the last pass left because their date is not loaded, and still is not.
	 * @returns {Element[]}
	 */
	waitingRows() {
		return [...this._undated].filter(row => row.isConnected && awaitsDate(row, this.idmu.window))
	}

	/**
	 * @returns {string}
	 */
	#stopReason() {
		if (this.isRefused()) return "refused"
		if (this.isAtLimit()) return "limit"
		return isPastRange(threadRoot(this.idmu), this.idmu.window) ? "range" : ""
	}

	/**
	 * "Keep newest" and a first day count from the newest message, wherever the thread is scrolled.
	 * @returns {boolean}
	 */
	startsAtNewest() {
		return readKeepNewest(this.idmu.window) > 0 || hasRangeStart(this.idmu.window)
	}

	/**
	 * @returns {string}
	 */
	endShared() {
		this._running = false
		return this.#tally()
	}

	reset() {
		this._allPagesLoaded = false
		this._pagesLoadedCount = 0
		this.#clearCounts()
		this.idmu.setStatusText("Ready")
	}

	/**
	 * @returns {Promise}
	 */
	async run() {
		console.debug("DefaultStrategy.run()")
		this.#clearCounts()
		this._pagesLoadedCount = 0
		this._running = true
		this._abortController = new AbortController()
		this.#clearKeepMarkers()
		this.#clearIgnoreMarkers()
		this.idmu.loadUIPI()
		const signal = this._abortController.signal
		try {
			let outcome = await this.#progressive(signal)

			// Race condition: on first page load, Instagram's React may not have
			// finished hydrating message components (role attributes missing).
			if (outcome === "done" && this._unsentCount === 0 && this._seenOwn === 0 && !signal.aborted) {
				for (let retry = 1; retry <= 3; retry++) {
					this.idmu.setStatusText(`No messages detected, retrying (${retry}/3)...`)
					console.debug(`DefaultStrategy: 0 messages found, retry ${retry}/3`)
					await new Promise(resolve => setTimeout(resolve, 2000))
					if (signal.aborted) break
					this._allPagesLoaded = false
					this._consecutiveFailures = 0
					this.#clearIgnoreMarkers()
					this.idmu.loadUIPI()
					outcome = await this.#progressive(signal)
					if (this._unsentCount > 0 || this._seenOwn > 0 || signal.aborted) break
				}
			}

			this.idmu.setStatusText(`${outcomeLine(signal.aborted ? "aborted" : outcome)} ${this.#tally()}`)
			console.debug("DefaultStrategy finished", outcome)
		} catch (ex) {
			console.error(ex)
			this.idmu.setStatusText(`Errored. ${this.#tally()}`)
			console.debug("DefaultStrategy errored")
		} finally {
			restoreCollapsedUnavailable(this.idmu.window)
			settleHiddenIncoming(this.idmu.window)
			this._running = false
		}
	}

	/**
	 * @returns {string}
	 */
	#tally() {
		const parts = [
			`${this._unsentCount} unsent`,
			`${this._skippedCount} skipped`,
			`${this._refusedCount} refused`,
		]
		if (this._missedCount > 0) {
			parts.push(`${this._missedCount} missed`)
		}
		if (this._keptCount > 0) {
			parts.push(`${this._keptCount} kept`)
		}
		return parts.join(", ")
	}

	#clearIgnoreMarkers() {
		this.idmu.window.document.querySelectorAll("[data-idmu-ignore], [data-idmu-tries]").forEach(el => {
			el.removeAttribute("data-idmu-ignore")
			el.removeAttribute("data-idmu-tries")
		})
	}

	#clearKeepMarkers() {
		this.idmu.window.document.querySelectorAll("[data-idmu-keep]").forEach(el => {
			el.removeAttribute("data-idmu-keep")
		})
	}

	/**
	 * Own messages in the current viewport, then one page older.
	 *
	 * @param {AbortSignal} signal
	 * @returns {Promise<string>}
	 */
	async #progressive(signal) {
		const outcome = await walkThread({
			idmu: this.idmu,
			signal,
			hold: this._hold,
			visit: (isLastPage) => this.#unsendViewport(signal, isLastPage),
			stopReason: () => this.#stopReason(),
			waiting: () => this.waitingRows(),
			fromNewest: this.startsAtNewest(),
			onPage: (page) => {
				const line = page === "fetched" ? "Loaded one older page" : "Scrolling older messages"
				this.idmu.setStatusText(`${line}... (${this.#tally()})`)
			},
		})
		this._allPagesLoaded = outcome === "done"
		return outcome
	}

	/**
	 * Unsend own messages that are already in view. Does not scroll.
	 * Every message handled is either gone or marked, so the loop ends when none are left in view.
	 *
	 * @param {AbortSignal} signal
	 * @param {boolean} isLastPage
	 * @returns {Promise<boolean>}
	 */
	async #unsendViewport(signal, isLastPage) {
		const root = threadRoot(this.idmu)
		if (!root) {
			return false
		}
		const view = this.idmu.window
		const undated = this._undated = new Set()
		let found = false
		pauseIncomingHide()
		try {
			this.#hideIncomingIfEnabled(root)
			while (signal.aborted === false && !this.isRefused() && !this.isAtLimit()) {
				await this._hold.gate(signal)
				if (signal.aborted) {
					break
				}
				const messageElement = getFirstVisibleMessage(root, { signal }, view, undated)
				if (!messageElement) {
					break
				}
				if (!isLastPage && this._keptNewest >= readKeepNewest(view) && awaitsDate(messageElement, view)) {
					// Its date separator is above it, maybe on the next page. Look again after that loads.
					messageElement.removeAttribute("data-idmu-ignore")
					undated.add(messageElement)
					continue
				}
				found = true
				await this.#unsendElement(messageElement, signal)
			}
		} finally {
			resumeIncomingHide(view)
		}
		return found
	}

	/**
	 * Their rows stay collapsed for the whole run. Hiding some brings others near, so repeat until none are left.
	 *
	 * @param {Element} root
	 */
	#hideIncomingIfEnabled(root) {
		if (!isHideIncomingEnabled(this.idmu.window)) {
			return
		}
		for (let pass = 0; pass < 20 && hideIncomingMessages(root, this.idmu.window) > 0; pass++);
	}

	/**
	 * @param {AbortSignal} run
	 * @returns {AbortController}
	 */
	#beginAction(run) {
		const action = new AbortController()
		this._actionAbort = action
		const onRun = () => action.abort("run")
		if (run.aborted) {
			action.abort("run")
		} else {
			run.addEventListener("abort", onRun)
		}
		action.release = () => run.removeEventListener("abort", onRun)
		return action
	}

	/**
	 * @param {AbortController} action
	 * @param {AbortSignal} run
	 * @returns {boolean}
	 */
	#wasSkipped(action, run) {
		return this._skip || (action.signal.aborted && !run.aborted)
	}

	/**
	 * @param {Element} messageElement
	 */
	#markSkipped(messageElement) {
		this._skip = false
		this._skippedCount++
		messageElement.setAttribute("data-idmu-ignore", "")
		stampRowMarker(messageElement)
		this.idmu.setStatusText(`Skipped. ${this.#tally()}`)
	}

	/**
	 * A menu miss is not a skip. Try the same message again, then leave it and say why.
	 *
	 * @param {Element} messageElement
	 * @param {AbortSignal} signal
	 * @returns {Promise<boolean>} true when the message should be picked again
	 */
	async #markMissed(messageElement, signal) {
		const tries = Number(messageElement.getAttribute("data-idmu-tries") || "0") + 1
		messageElement.setAttribute("data-idmu-tries", String(tries))
		if (tries < 3) {
			messageElement.removeAttribute("data-idmu-ignore")
			this.idmu.setStatusText(`Menu didn't open. Trying again (${tries}/3). ${this.#tally()}`)
			await waitFor(600, signal, this._hold)
			return true
		}
		messageElement.setAttribute("data-idmu-ignore", "")
		stampRowMarker(messageElement)
		this._missedCount++
		this._consecutiveFailures++
		this.idmu.setStatusText(`Menu didn't open. Left that message. ${this.#tally()}`)
		return false
	}

	/**
	 * @param {Element} messageElement
	 * @param {"keep-newest"|"keep-date"|"keep-words"|"keep-kind"} reason
	 */
	#markKept(messageElement, reason) {
		this._keptCount++
		if (reason === "keep-newest") {
			this._keptRows.set(messageElement, this.#rowIdentity(messageElement))
		}
		messageElement.setAttribute("data-idmu-keep", "")
		messageElement.setAttribute("data-idmu-ignore", "")
		stampRowMarker(messageElement)
		if (reason === "keep-date" && !messageTime(messageElement)) {
			this.idmu.setStatusText(`Left. No readable date. ${this.#tally()}`)
			return
		}
		this.idmu.setStatusText(`Left ${KEPT_REASONS[reason]}. ${this.#tally()}`)
	}

	/**
	 * Survives Instagram unmounting the row and mounting it again without this script's markers.
	 *
	 * @param {Element} messageElement
	 * @returns {string}
	 */
	#rowIdentity(messageElement) {
		const key = rowKey(messageElement)
		// A short key is a position in the list, and positions shift.
		return key.length >= 8 ? key : rowMarkerSignature(messageElement).split("|").slice(1).join("|")
	}

	/**
	 * A kept message whose row was unmounted and mounted again. While the kept row is still there,
	 * another row with the same text is another message.
	 *
	 * @param {Element} messageElement
	 * @returns {boolean}
	 */
	#isKeptAgain(messageElement) {
		if (this._keptRows.size === 0) {
			return false
		}
		const identity = this.#rowIdentity(messageElement)
		for (const [row, kept] of this._keptRows) {
			if (kept === identity && !(row.isConnected && row.hasAttribute("data-idmu-keep"))) {
				this._keptRows.delete(row)
				this._keptRows.set(messageElement, identity)
				return true
			}
		}
		return false
	}

	/**
	 * @returns {string}
	 */
	#slowForRateLimit() {
		const current = effectivePace(this.idmu.window)
		if (current <= 1) {
			return ""
		}
		const next = holdPace(this.idmu.window, current - 1)
		return ` Slowed to ${paceLabel(next)}.`
	}

	/**
	 * @param {Element} messageElement
	 * @param {AbortSignal} signal
	 */
	async #unsendElement(messageElement, signal) {
		if (signal.aborted) {
			return
		}
		this._seenOwn++
		if (this.#isKeptAgain(messageElement)) {
			messageElement.setAttribute("data-idmu-keep", "")
			stampRowMarker(messageElement)
			return
		}
		const quota = { keptNewest: this._keptNewest }
		const decision = decideUnsend(messageElement, this.idmu.window, quota)
		this._keptNewest = quota.keptNewest
		if (decision !== "unsend") {
			this.#markKept(messageElement, decision)
			return
		}
		const action = this.#beginAction(signal)
		try {
			await this._hold.gate(action.signal)
			this.idmu.setStatusText(`Unsending message... (${this.#tally()})`)
			const uipiMessage = new UIPIMessage(new UIMessage(messageElement))

			const pace = effectivePace(this.idmu.window)
			const waitMs = remainingGapMs(this.idmu.window)
			if (waitMs > 0) {
				this.idmu.setStatusText(`Waiting ${(waitMs / 1000).toFixed(1)}s... (${this.#tally()})`)
				await waitFor(waitMs, action.signal, this._hold)
			}

			if (this.#wasSkipped(action, signal)) {
				this.#markSkipped(messageElement)
				return
			}
			if (signal.aborted) return

			const unsent = await uipiMessage.unsend(action)
			if (unsent === true) {
				// Counted even when Skip or Stop arrived during the confirm: the message is gone.
				noteAction(this.idmu.window)
				this._skip = false
				this._lastUnsendDate = new Date()
				this._unsentCount++
				this._consecutiveFailures = 0
				this._refusedInARow = 0
				if (this.idmu.uipi && this.idmu.uipi.ui) {
					this.idmu.uipi.ui.lastScrollTop = null
				}
				this.idmu.setStatusText(`Unsent. (${this.#tally()})`)
				await waitFor(confirmWaitMs(pace), action.signal, this._hold)
				this._skip = false
				return
			}
			if (this.#wasSkipped(action, signal)) {
				this.#markSkipped(messageElement)
				return
			}
			if (signal.aborted) return
			if (unsent === "refused") {
				console.debug("DefaultStrategy: confirm did not clear the message")
				noteAction(this.idmu.window)
				messageElement.setAttribute("data-idmu-ignore", "")
				stampRowMarker(messageElement)
				this._consecutiveFailures++
				this._refusedCount++
				this._refusedInARow++
				if (this.isRefused()) return
				const backoffMs = Math.min(15000, 2000 * this._refusedInARow)
				const slowed = this.#slowForRateLimit()
				this.idmu.setStatusText(`Rate limit.${slowed} Backing off ${(backoffMs / 1000).toFixed(0)}s... (${this.#tally()})`)
				await waitFor(backoffMs, signal, this._hold)
			} else {
				console.debug("DefaultStrategy: unsend returned false")
				await this.#markMissed(messageElement, signal)
			}
		} catch (ex) {
			if (this.#wasSkipped(action, signal)) {
				this.#markSkipped(messageElement)
				return
			}
			if (signal.aborted) return
			console.error(ex)
			const retrying = await this.#markMissed(messageElement, signal)
			if (!retrying) {
				const backoffMs = Math.min(8000, 1000 * this._consecutiveFailures)
				await waitFor(backoffMs, signal, this._hold)
			}
		} finally {
			action.release()
			if (this._actionAbort === action) {
				this._actionAbort = null
			}
		}
	}

}

export { DefaultStrategy }
