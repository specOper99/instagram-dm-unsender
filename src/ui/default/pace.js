/** @module pace Human-paced gaps between unsends and reaction removals */

const STORAGE_KEY = "idmu-pace"

const BANDS = [
	null,
	[2400, 4600],
	[1500, 3000],
	[800, 1900],
	[400, 1000],
	[180, 520],
]

const LABELS = ["", "Slow", "Relaxed", "Normal", "Brisk", "Fast"]

/**
 * @param {number} level
 * @returns {number}
 */
export function clampPace(level) {
	const rounded = Math.round(Number(level))
	if (!Number.isFinite(rounded)) {
		return 3
	}
	return Math.min(5, Math.max(1, rounded))
}

/**
 * @param {number} level
 * @returns {string}
 */
export function paceLabel(level) {
	return LABELS[clampPace(level)]
}

/**
 * @param {Window} window
 * @returns {number}
 */
export function readPace(window) {
	try {
		const value = window.localStorage.getItem(STORAGE_KEY)
		if (value === null) {
			return 3
		}
		return clampPace(value)
	} catch (error) {
		console.debug(error)
		return 3
	}
}

/**
 * @param {Window} window
 * @param {number} level
 */
export function writePace(window, level) {
	try {
		window.localStorage.setItem(STORAGE_KEY, String(clampPace(level)))
	} catch (error) {
		console.debug(error)
	}
}

/**
 * Pace for the current run. A rate-limit hold overrides the saved slider until the run ends
 * or the user moves the slider.
 *
 * @param {Window} window
 * @returns {number}
 */
export function effectivePace(window) {
	if (window.__idmuPaceHold != null) {
		return clampPace(window.__idmuPaceHold)
	}
	return readPace(window)
}

/**
 * @param {Window} window
 * @param {number} level
 * @returns {number}
 */
export function holdPace(window, level) {
	const next = clampPace(level)
	window.__idmuPaceHold = next
	window.dispatchEvent(new window.CustomEvent("idmu-pace-hold", { detail: next }))
	return next
}

/**
 * @param {Window} window
 */
export function clearPaceHold(window) {
	window.__idmuPaceHold = null
}

/**
 * Gap before the next click. Two rolls pull the wait toward the middle of the band.
 * About one click in eight also hesitates longer.
 *
 * @param {number} level 1 slow, 5 fast
 * @param {() => number} [random]
 * @returns {number}
 */
export function humanGapMs(level, random = Math.random) {
	const [min, max] = BANDS[clampPace(level)]
	const towardMiddle = (random() + random()) / 2
	let ms = min + (max - min) * towardMiddle
	if (random() < 0.12) {
		ms += min * (0.5 + random() * 0.8)
	}
	return Math.round(ms)
}

/**
 * Both jobs click on the same account, so the gap is measured from the last click of either one.
 *
 * @param {Window} window
 */
export function noteAction(window) {
	window.__idmuLastAction = Date.now()
}

/**
 * What is left of a human gap since the last click.
 *
 * @param {Window} window
 * @returns {number}
 */
export function remainingGapMs(window) {
	if (!window.__idmuLastAction) {
		return 0
	}
	return Math.max(0, humanGapMs(effectivePace(window)) - (Date.now() - window.__idmuLastAction))
}

/**
 * How long to leave the click alone so Instagram can accept it.
 *
 * @param {number} level
 * @returns {number}
 */
export function confirmWaitMs(level) {
	return [0, 1200, 1000, 800, 500, 320][clampPace(level)]
}

/**
 * Shared pause switch. A paused run keeps its place. Stop still aborts it.
 *
 * @param {function(): void} [onPark] The run has reached a gate and does nothing until it is resumed. Called on every gate.
 * @returns {{ isPaused: () => boolean, pause: () => void, resume: () => void, gate: (signal?: AbortSignal) => Promise<void> }}
 */
export function createHold(onPark = () => {}) {
	let paused = false
	const waiters = new Set()
	return {
		isPaused() {
			return paused
		},
		pause() {
			paused = true
		},
		resume() {
			paused = false
			for (const wake of waiters) {
				wake()
			}
			waiters.clear()
		},
		gate(signal) {
			if (!paused || signal?.aborted) {
				return Promise.resolve()
			}
			onPark()
			return new Promise(resolve => {
				const wake = () => {
					if (signal) {
						signal.removeEventListener("abort", wake)
					}
					waiters.delete(wake)
					resolve()
				}
				waiters.add(wake)
				if (signal) {
					signal.addEventListener("abort", wake)
				}
			})
		},
	}
}

/**
 * @param {number} ms
 * @param {AbortSignal} [signal]
 * @param {{ isPaused: () => boolean, gate: (signal?: AbortSignal) => Promise<void> }} [hold]
 * @returns {Promise<void>}
 */
export function waitFor(ms, signal, hold) {
	if (!ms || ms < 0 || signal?.aborted) {
		return Promise.resolve()
	}
	return (async () => {
		let left = ms
		while (left > 0) {
			if (signal?.aborted) {
				return
			}
			if (hold?.isPaused()) {
				await hold.gate(signal)
			}
			if (signal?.aborted) {
				return
			}
			const slice = Math.min(250, left)
			await new Promise(resolve => {
				const timer = setTimeout(finish, slice)
				const onAbort = () => finish()
				function finish() {
					clearTimeout(timer)
					if (signal) {
						signal.removeEventListener("abort", onAbort)
					}
					resolve()
				}
				if (signal) {
					signal.addEventListener("abort", onAbort)
				}
			})
			if (signal?.aborted) {
				return
			}
			left -= slice
		}
	})()
}
