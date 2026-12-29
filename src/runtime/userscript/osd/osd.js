/** @module ui IDMU's own ui/overlay
 * Provide a button to unsend messages
 */

import { createMenuButtonElement } from "./menu-button.js"
import { createMenuElement } from "./menu.js"
import { FILTERS_STYLE, createFilters } from "./filters.js"
import IDMU from "../../../idmu/idmu.js"
import { DefaultStrategy } from "../../../ui/default/unsend-strategy.js"
import { RemoveReactionsStrategy } from "../../../ui/default/remove-reactions-strategy.js"
import { isHideIncomingEnabled, setHideIncomingEnabled, syncHideIncoming } from "../../../ui/default/hide-incoming.js"
import { paceLabel, readPace, writePace, createHold, clearPaceHold } from "../../../ui/default/pace.js"
import { countOwnMessagesOnScreen, findMessagesWrapper, threadTitle } from "../../../ui/default/dom-lookup.js"
import { isRangeReversed } from "../../../ui/default/run-filters.js"
import { isFinishedStatus, playDonePing } from "../../../ui/default/done-ping.js"
import { hasOpenConfirm } from "../../../ui/default/ui-message.js"
import { rememberPlace } from "../../../ui/default/paused-place.js"
import { dismissWithEscape } from "../../../ui/default/safe-press.js"
import { runInterleaved } from "../../../ui/default/combined-run.js"

const MESSAGES_KEY = "idmu-run-messages"
const REACTIONS_KEY = "idmu-run-reactions"
const PING_KEY = "idmu-ping"
const POLL_MS = 1000

/**
 * @param {Window} window
 * @param {string} key
 * @param {boolean} fallback
 * @returns {boolean}
 */
function readPref(window, key, fallback) {
	try {
		const value = window.localStorage.getItem(key)
		if (value === null) {
			return fallback
		}
		return value === "1"
	} catch (error) {
		console.debug(error)
		return fallback
	}
}

/**
 * @param {Window} window
 * @param {string} key
 * @param {boolean} enabled
 */
function writePref(window, key, enabled) {
	try {
		window.localStorage.setItem(key, enabled ? "1" : "0")
	} catch (error) {
		console.debug(error)
	}
}

/**
 * Writing the same text again still counts as a page change, and every observer on the page runs for it.
 *
 * @param {Element} element
 * @param {string} text
 */
function setText(element, text) {
	if (element.textContent !== text) {
		element.textContent = text
	}
}

/**
 * @param {Document} document
 * @returns {HTMLStyleElement}
 */
function createSwitchStyle(document) {
	const style = document.createElement("style")
	style.id = "idmu-style"
	style.textContent = `
		#idmu-menu .idmu-switch {
			display: flex;
			align-items: center;
			gap: 8px;
			color: white;
			font-size: 13px;
			line-height: 1.2;
			cursor: pointer;
			user-select: none;
		}
		#idmu-menu .idmu-switch input {
			appearance: none;
			width: 36px;
			height: 20px;
			margin: 0;
			border-radius: 999px;
			background: #3a3a3a;
			position: relative;
			cursor: pointer;
			flex: 0 0 auto;
		}
		#idmu-menu .idmu-switch input::after {
			content: "";
			position: absolute;
			top: 2px;
			left: 2px;
			width: 16px;
			height: 16px;
			border-radius: 50%;
			background: white;
		}
		#idmu-menu .idmu-switch input:checked {
			background: #4A5DF9;
		}
		#idmu-menu .idmu-switch input:checked::after {
			transform: translateX(16px);
		}
		#idmu-menu .idmu-switch input:disabled {
			opacity: 0.45;
			cursor: default;
		}
		#idmu-menu .idmu-pace {
			display: flex;
			align-items: center;
			gap: 8px;
			color: white;
			font-size: 13px;
		}
		#idmu-menu .idmu-pace input[type="range"] {
			flex: 1;
			accent-color: #4A5DF9;
			cursor: pointer;
		}
		#idmu-menu .idmu-pace-value {
			width: 58px;
			text-align: right;
			font-size: 12px;
		}
		#idmu-actions {
			display: flex;
			gap: 8px;
		}
		#idmu-actions button {
			flex: 1;
		}
		#idmu-count, #idmu-tab-warning, #idmu-thread {
			color: white;
			font-size: 12px;
			line-height: 1.3;
			text-align: center;
		}
		#idmu-thread {
			font-size: 13px;
			font-weight: 600;
			white-space: nowrap;
			overflow: hidden;
			text-overflow: ellipsis;
		}
		#idmu-tab-warning {
			color: #FFD37A;
		}
		#idmu-menu .idmu-field {
			display: flex;
			align-items: center;
			gap: 8px;
			color: white;
			font-size: 13px;
		}
		#idmu-menu .idmu-field span {
			flex: 0 0 auto;
		}
		#idmu-menu .idmu-field input, #idmu-menu .idmu-field select {
			flex: 1;
			min-width: 0;
			background: #1c1c1c;
			color: white;
			border: 1px solid #3a3a3a;
			border-radius: 8px;
			padding: 4px 6px;
			font-size: 12px;
			color-scheme: dark;
		}
		${FILTERS_STYLE}
	`
	return style
}

/**
 * @param {Document} document
 * @param {string} id
 * @param {string} label
 * @param {string} title
 * @param {boolean} checked
 * @param {function(boolean): void} onChange
 * @returns {HTMLLabelElement}
 */
function createSwitch(document, id, label, title, checked, onChange) {
	const wrap = document.createElement("label")
	wrap.id = id
	wrap.className = "idmu-switch"
	wrap.title = title
	const input = document.createElement("input")
	input.type = "checkbox"
	input.checked = checked
	input.addEventListener("change", () => onChange(input.checked))
	wrap.append(input, document.createTextNode(label))
	return wrap
}

import { createAlertsWrapperElement } from "./alert.js"
import { createOverlayElement } from "./overlay.js"
import { BUTTON_STYLE } from "./style/instagram.js"
/* eslint-disable-next-line no-unused-vars */
import { UnsendStrategy } from "../../../ui/unsend-strategy.js"

/**
 * Instagram navigates threads with history.pushState and does not replace document.body.
 * Hook each window once so the menu can appear after the URL changes.
 *
 * @param {Window} window
 */
function ensureNavigationHook(window) {
	if (window.__idmuNavigationHooked) {
		return
	}
	window.__idmuNavigationHooked = true
	window.__idmuNavigationListeners = new Set()
	const notify = () => {
		for (const listener of window.__idmuNavigationListeners) {
			listener()
		}
	}
	window.addEventListener("popstate", notify)
	for (const method of ["pushState", "replaceState"]) {
		const original = window.history[method]
		window.history[method] = function(...args) {
			const result = original.apply(this, args)
			notify()
			return result
		}
	}
}

/**
 * @param {Window} window
 * @param {function} listener
 */
function watchNavigation(window, listener) {
	ensureNavigationHook(window)
	window.__idmuNavigationListeners.add(listener)
}

class OSD {
	/**
	 *
	 * @param {Document} document
	 * @param {HTMLDivElement} root
	 * @param {HTMLDivElement} overlayElement
	 * @param {HTMLDivElement} menuElement
	 * @param {HTMLButtonElement} unsendThreadMessagesButton
	 * @param {HTMLDivElement} statusElement
	 */
	constructor(document, root, overlayElement, menuElement, unsendThreadMessagesButton, statusElement) {
		this._document = document
		this._root = root
		this._overlayElement = overlayElement
		this._menuElement = menuElement
		this._statusElement = statusElement
		this._unsendThreadMessagesButton = unsendThreadMessagesButton
		this._idmu = new IDMU(this.window, this.onStatusText.bind(this))
		this._strategy = new DefaultStrategy(this._idmu) // TODO move out
		this._reactionStrategy = new RemoveReactionsStrategy(this._idmu)
		this._hold = createHold(() => this.#onParked())
		this._locked = false
		this._returnToPlace = null
		this._strategy.setHold(this._hold)
		this._reactionStrategy.setHold(this._hold)
		this._activeStrategy = null
		this._activeButton = null
		this._busy = false
		this._runGeneration = 0
	}

	/**
	 *
	 * @param {window} window
	 * @returns {OSD}
	 */
	static render(window) {
		console.debug("render")
		const ui = OSD.create(window.document)
		window.document.body.appendChild(ui.root)
		return ui
	}

	/**
	 *
	 * @param   {Document} document
	 * @returns {OSD}
	 */
	static create(document) {
		const root = document.createElement("div")
		root.id = "idmu-root"
		const menuElement = createMenuElement(document)
		const overlayElement = createOverlayElement(document)
		const alertsWrapperElement = createAlertsWrapperElement(document)
		const view = document.defaultView
		const startButton = createMenuButtonElement(document, "Start", BUTTON_STYLE.PRIMARY)
		startButton.id = "idmu-start"
		const skipButton = createMenuButtonElement(document, "Skip", BUTTON_STYLE.PRIMARY)
		skipButton.id = "idmu-skip"
		skipButton.title = "Drop the message or reaction that's stuck and move on"
		skipButton.style.backgroundColor = "#262626"
		skipButton.style.display = "none"
		const stopButton = createMenuButtonElement(document, "Stop", BUTTON_STYLE.PRIMARY)
		stopButton.id = "idmu-stop"
		stopButton.style.backgroundColor = "#FA383E"
		stopButton.style.display = "none"
		const actions = document.createElement("div")
		actions.id = "idmu-actions"
		actions.append(startButton, skipButton, stopButton)
		const messagesSwitch = createSwitch(
			document,
			"idmu-run-messages",
			"Messages",
			"Unsend your messages",
			readPref(view, MESSAGES_KEY, true),
			(enabled) => writePref(view, MESSAGES_KEY, enabled),
		)
		const reactionsSwitch = createSwitch(
			document,
			"idmu-run-reactions",
			"Reactions",
			"Remove your reactions on their messages",
			readPref(view, REACTIONS_KEY, false),
			(enabled) => writePref(view, REACTIONS_KEY, enabled),
		)
		const hideIncomingLabel = createSwitch(
			document,
			"idmu-hide-incoming",
			"Hide their messages",
			"Hide the other person's messages while this is on. Shared posts included. Your messages stay visible.",
			isHideIncomingEnabled(view),
			(enabled) => setHideIncomingEnabled(view, enabled),
		)
		const pace = document.createElement("label")
		pace.className = "idmu-pace"
		pace.title = "Gap between clicks. Slow is uneven and longer. Fast is still uneven, just shorter. Stop cuts a wait short."
		const paceName = document.createElement("span")
		paceName.textContent = "Speed"
		const paceInput = document.createElement("input")
		paceInput.type = "range"
		paceInput.id = "idmu-pace"
		paceInput.min = "1"
		paceInput.max = "5"
		paceInput.step = "1"
		paceInput.value = String(readPace(view))
		const paceValue = document.createElement("span")
		paceValue.className = "idmu-pace-value"
		paceValue.textContent = paceLabel(paceInput.value)
		paceInput.addEventListener("input", () => {
			clearPaceHold(view)
			writePace(view, paceInput.value)
			paceValue.textContent = paceLabel(paceInput.value)
		})
		pace.append(paceName, paceInput, paceValue)
		const filters = createFilters(document)
		const pingSwitch = createSwitch(
			document,
			"idmu-ping",
			"Ping when done",
			"Play a short tone when the run finishes. The tab still has to stay in front.",
			readPref(view, PING_KEY, true),
			(enabled) => writePref(view, PING_KEY, enabled),
		)
		const threadElement = document.createElement("div")
		threadElement.id = "idmu-thread"
		const countElement = document.createElement("div")
		countElement.id = "idmu-count"
		countElement.textContent = "0 of yours on screen"
		const tabWarning = document.createElement("div")
		tabWarning.id = "idmu-tab-warning"
		tabWarning.textContent = "This tab is in the background. Timers freeze until you come back."
		tabWarning.style.display = "none"
		const statusElement = document.createElement("div")
		statusElement.textContent = "Ready"
		statusElement.id = "idmu-status"
		statusElement.style.color = "white"
		statusElement.style.fontSize = "12px"
		statusElement.style.lineHeight = "1.3"
		statusElement.style.textAlign = "center"
		document.body.appendChild(overlayElement)
		document.body.appendChild(alertsWrapperElement)
		document.head.appendChild(createSwitchStyle(document))
		menuElement.appendChild(threadElement)
		menuElement.appendChild(messagesSwitch)
		menuElement.appendChild(reactionsSwitch)
		menuElement.appendChild(hideIncomingLabel)
		menuElement.appendChild(filters.element)
		menuElement.appendChild(pace)
		menuElement.appendChild(pingSwitch)
		menuElement.appendChild(countElement)
		menuElement.appendChild(actions)
		menuElement.appendChild(tabWarning)
		menuElement.appendChild(statusElement)
		root.appendChild(menuElement)
		const ui = new OSD(document, root, overlayElement, menuElement, startButton, statusElement)
		ui._messagesInput = messagesSwitch.querySelector("input")
		ui._reactionsInput = reactionsSwitch.querySelector("input")
		ui._filters = filters
		ui._countElement = countElement
		ui._threadElement = threadElement
		ui._paceInput = paceInput
		ui._paceValue = paceValue
		ui._pingInput = pingSwitch.querySelector("input")
		ui._suppressPing = false
		ui._tabWarning = tabWarning
		ui._skipButton = skipButton
		ui._stopButton = stopButton
		document.addEventListener("keydown", (event) => ui.#onWindowKeyEvent(event)) // TODO test
		document.addEventListener("keyup", (event) => ui.#onWindowKeyEvent(event)) // TODO test
		document.addEventListener("visibilitychange", () => ui.#onVisibilityChange())
		view.addEventListener("idmu-pace-hold", (event) => {
			ui._paceInput.value = String(event.detail)
			ui._paceValue.textContent = paceLabel(event.detail)
		})
		startButton.addEventListener("click", () => ui.#onActionButtonClick())
		skipButton.addEventListener("click", () => ui.#onSkipClick())
		stopButton.addEventListener("click", () => ui.#onStopClick())
		ui._mutationObserver = new MutationObserver((mutations) => ui.#onMutations(ui, mutations))
		ui._mutationObserver.observe(document.body, { childList: true }) // TODO test
		startButton.dataTextContent = startButton.textContent
		startButton.dataBackgroundColor = startButton.style.backgroundColor
		const sync = () => ui.#syncThreadVisibility()
		watchNavigation(document.defaultView, sync)
		document.addEventListener("click", (event) => {
			// The run clicks too. Only a person can open another chat.
			if (event.isTrusted) {
				document.defaultView.setTimeout(sync, 0)
			}
		}, true)
		const timer = setInterval(sync, POLL_MS)
		if (timer && typeof timer.unref === "function") {
			timer.unref()
		}
		sync()
		return ui
	}

	/**
	 *
	 * @param {string} text
	 */
	onStatusText(text) {
		setText(this.statusElement, text)
		if (!this._suppressPing && this._pingInput && this._pingInput.checked && isFinishedStatus(text)) {
			playDonePing(this.window)
		}
	}

	#setRunSwitchesDisabled(disabled) {
		if (this._messagesInput) {
			this._messagesInput.disabled = disabled
		}
		if (this._reactionsInput) {
			this._reactionsInput.disabled = disabled
		}
		// Clearing a filter halfway would unsend messages the run was started to keep.
		this._filters?.setDisabled(disabled)
	}

	/**
	 * Cover the page and block the keyboard, so a stray click does not land in the middle of an unsend.
	 */
	#lockPage() {
		this._locked = true
		this.overlayElement.style.display = ""
		this.overlayElement.focus()
	}

	/**
	 * Give the page back.
	 *
	 * @param {boolean} [tidy=true] Close a menu the run left open. While the page was locked nobody else can have opened one.
	 */
	#unlockPage(tidy = true) {
		if (tidy && this._locked && this.document.querySelector("[role=dialog], [role=menu], [role=listbox]")) {
			dismissWithEscape(this.document)
		}
		this._locked = false
		this.overlayElement.style.display = "none"
	}

	/**
	 * A paused run finishes the message it is on. Only then is it safe to hand the page over.
	 */
	#onParked() {
		if (!this._returnToPlace) {
			this.#unlockPage()
			this._returnToPlace = rememberPlace(this.window)
		}
		this.onStatusText("Paused. You can use the chat. Resume goes back to this place.")
	}

	async #startRun() {
		const generation = ++this._runGeneration
		this._busy = true
		const button = this.unsendThreadMessagesButton
		const messages = this._messagesInput.checked
		const reactions = this._reactionsInput.checked
		this._activeButton = button
		this._activeStrategy = reactions ? this._reactionStrategy : this._strategy
		this.#lockPage()
		button.textContent = "Pause"
		button.style.backgroundColor = "#363636"
		this._stopButton.style.display = ""
		this._skipButton.style.display = ""
		this.statusElement.style.color = "white"
		this._suppressPing = true
		this.#setRunSwitchesDisabled(true)
		this._mutationObserver.disconnect()
		try {
			// Both jobs share each loaded page. A second full walk cannot get back to the newest messages: Instagram's column-reverse list keeps scrollTop at 0 on the oldest page.
			if (reactions && messages) {
				this._activeStrategy = this._reactionStrategy
				await runInterleaved(this._idmu, this._strategy, this._reactionStrategy, this._hold)
			} else if (reactions) {
				this._activeStrategy = this._reactionStrategy
				await this._reactionStrategy.run()
			} else if (messages) {
				this._activeStrategy = this._strategy
				await this._strategy.run()
			}
		} catch(error) {
			console.error(error)
			if (this.strategy.isRunning()) {
				this.strategy.stop()
			}
			this.statusElement.innerHTML = `<span style="color: red">An error occured, <a href="https://github.com/thoughtsunificator/instagram-dm-unsender/issues/new?template=bug_report.md">please open an issue</a></span>`
		} finally {
			if (generation !== this._runGeneration) {
				return
			}
			this._busy = false
			this._suppressPing = false
			// First, so nothing that fails after it can leave the page locked.
			this.#onRunFinished()
			if (this._pingInput && this._pingInput.checked && isFinishedStatus(this.statusElement.textContent)) {
				playDonePing(this.window)
			}
		}
	}

	/**
	 *
	 * @param {OSD} ui
	 */
	#onMutations(ui) {
		if(ui.root.ownerDocument.querySelector("[id^=mount] > div > div > div") !== null && ui) {
			if(this._mutationObserver) {
				this._mutationObserver.disconnect()
			}
			this._mutationObserver = new MutationObserver(ui.#onMutations.bind(this, ui))
			this._mutationObserver.observe(ui.root.ownerDocument.querySelector("[id^=mount] > div > div > div"), { childList: true, attributes: true })
		}
		this.#syncThreadVisibility()
	}

	/**
	 * Show the menu on an open thread. Hide it everywhere else.
	 * Reset only when the thread identity changes, so a background poll
	 * does not wipe an in-progress run.
	 */
	#syncThreadVisibility() {
		const threadKey = this.#threadKey()
		if (threadKey) {
			if (this._threadKey !== threadKey) {
				const left = this._threadKey
				this._threadKey = threadKey
				if (left && (this._busy || this.strategy.isRunning())) {
					// Another chat is open now. Carrying on would unsend messages in it.
					this.#stopRun()
				} else if (!this.strategy.isRunning()) {
					this._strategy.reset()
					this._reactionStrategy.reset()
				}
				syncHideIncoming(this.window)
			}
			this.root.style.display = ""
			if (this.document.visibilityState !== "hidden") {
				this.#refreshCount()
				this.#refreshThread()
			}
			return
		}
		if (this._threadKey && (this._busy || this.strategy.isRunning())) {
			this.#stopRun()
		}
		this._threadKey = ""
		this.root.style.display = "none"
		if (this._threadElement) {
			this._threadElement.textContent = ""
		}
	}

	/**
	 * @returns {string}
	 */
	#threadKey() {
		const path = this.window.location.pathname.replace(/\/+$/, "")
		if (path.startsWith("/direct/t/") || path.startsWith("/direct/partnerships/t/")) {
			return path
		}
		if (path !== "/direct" && !path.startsWith("/direct/")) {
			return ""
		}
		const composer = this.document.querySelector("[contenteditable='true'][role='textbox'], [contenteditable='true'][aria-label^='Message']")
		if (!composer) {
			return ""
		}
		const rect = composer.getBoundingClientRect()
		if (rect.width <= 80 || rect.height <= 0) {
			return ""
		}
		return `${path}#thread`
	}

	/**
	 *
	 * @param {OSD} ui
	 * @param {Event} event
	 */
	#onActionButtonClick() {
		if (this._busy) {
			if (!this.strategy.isRunning()) {
				return
			}
			if (this._hold.isPaused()) {
				if (this._returnToPlace && hasOpenConfirm(this.document)) {
					// The run would take that dialog for its own.
					this.onStatusText("Close the Unsend window first, then press Resume.")
					return
				}
				this.#lockPage()
				this._returnToPlace?.()
				this._returnToPlace = null
				this.onStatusText("Resuming...")
				this._hold.resume()
				this.unsendThreadMessagesButton.textContent = "Pause"
				this.unsendThreadMessagesButton.style.backgroundColor = "#363636"
			} else {
				this._hold.pause()
				this.unsendThreadMessagesButton.textContent = "Resume"
				this.unsendThreadMessagesButton.style.backgroundColor = "#4A5DF9"
				this.onStatusText("Pausing. Finishing the current step first...")
			}
			return
		}
		if (!this._messagesInput.checked && !this._reactionsInput.checked) {
			this.onStatusText("Turn on Messages, Reactions, or both.")
		} else if (isRangeReversed(this.window)) {
			this.onStatusText("The From date is after the To date. Fix the dates first.")
		} else {
			console.debug("User asked for processing to start; UI interaction will be disabled in the meantime")
			this.#startRun()
		}
	}

	#onStopClick() {
		if (!this._busy && !this.strategy.isRunning() && !this._hold.isPaused()) {
			return
		}
		console.debug("User asked for processing to stop")
		this.#stopRun()
	}

	/**
	 * A paused run has to wake up to notice that it was stopped.
	 */
	#stopRun() {
		this._strategy.stop()
		this._reactionStrategy.stop()
		this._returnToPlace = null
		this._hold.resume()
		// What is left of the run only closes its own menu, so there is no reason to wait for it.
		this.#unlockPage(false)
	}

	#onSkipClick() {
		if (this._strategy.isRunning()) {
			this._strategy.skipCurrent()
		}
		if (this._reactionStrategy.isRunning()) {
			this._reactionStrategy.skipCurrent()
		}
	}

	#onVisibilityChange() {
		if (!this._tabWarning) {
			return
		}
		this._tabWarning.style.display = this.document.visibilityState === "hidden" ? "" : "none"
	}

	#refreshCount() {
		if (!this._countElement) {
			return
		}
		let count = 0
		try {
			const root = findMessagesWrapper(this.window)
			if (root) {
				count = countOwnMessagesOnScreen(root, this.window)
			}
		} catch (error) {
			console.debug(error)
		}
		setText(this._countElement, `${count} of yours on screen`)
	}

	#refreshThread() {
		if (!this._threadElement) {
			return
		}
		try {
			const title = threadTitle(this.window)
			setText(this._threadElement, title)
			if (this._threadElement.title !== title) {
				this._threadElement.title = title
			}
		} catch (error) {
			console.debug(error)
		}
	}

	#restorePace() {
		clearPaceHold(this.window)
		if (!this._paceInput) {
			return
		}
		this._paceInput.value = String(readPace(this.window))
		if (this._paceValue) {
			this._paceValue.textContent = paceLabel(this._paceInput.value)
		}
	}

	/**
	 *
	 * @param {Event} event
	 * @returns {boolean}
	 */
	#onWindowKeyEvent(event) {
		if(this._locked && (event.isTrusted || event.key !== "Escape")) {
			console.log("User interaction is disabled as the unsending is still running; Please pause or stop the execution first.")
			event.stopImmediatePropagation()
			event.preventDefault()
			event.stopPropagation()
			this.overlayElement.focus()
			return false
		}
	}

	#onRunFinished() {
		console.debug("render onRunFinished")
		this._returnToPlace = null
		this._hold.resume()
		this.#unlockPage()
		this.#restorePace()
		const button = this._activeButton || this.unsendThreadMessagesButton
		button.textContent = button.dataTextContent
		button.style.backgroundColor = button.dataBackgroundColor
		if (this._stopButton) {
			this._stopButton.style.display = "none"
		}
		if (this._skipButton) {
			this._skipButton.style.display = "none"
		}
		this.#setRunSwitchesDisabled(false)
		this.statusElement.style.color = "white"
		this._activeStrategy = null
		this._activeButton = null
		if (this._mutationObserver) {
			this._mutationObserver.disconnect()
			this._mutationObserver.observe(this._document.body, { childList: true }) // TODO test
		}
	}

	/**
	 * @readonly
	 * @type {Document}
	 */
	get document() {
		return this._document
	}

	/**
	 * @readonly
	 * @type {Window}
	 */
	get window() {
		return this._document.defaultView
	}

	/**
	 * @readonly
	 * @type {HTMLDivElement}
	 */
	get root() {
		return this._root
	}

	/**
	 * @readonly
	 * @type {HTMLDivElement}
	 */
	get overlayElement() {
		return this._overlayElement
	}

	/**
	 * @readonly
	 * @type {HTMLDivElement}
	 */
	get menuElement() {
		return this._menuElement
	}

	/**
	 * @readonly
	 * @type {HTMLButtonElement}
	 */
	get unsendThreadMessagesButton() {
		return this._unsendThreadMessagesButton
	}

	/**
	 * @readonly
	 * @type {HTMLDivElement}
	 */
	get statusElement() {
		return this._statusElement
	}

	/**
	 * @readonly
	 * @type {UnsendStrategy}
	 */
	get strategy() { // TODO move out
		return this._activeStrategy || this._strategy
	}

	/**
	 * @readonly
	 * @type {IDMU}
	 */
	get idmu() {
		return this._idmu
	}

}

export default OSD
