/** @module done-ping A short tone when a run reaches Done, Aborted, or Errored */

/**
 * @param {Window} window
 */
export function playDonePing(window) {
	const AudioContext = window.AudioContext || window.webkitAudioContext
	if (typeof AudioContext !== "function") {
		return
	}
	try {
		const ctx = new AudioContext()
		const osc = ctx.createOscillator()
		const gain = ctx.createGain()
		const start = ctx.currentTime || 0
		osc.type = "sine"
		osc.frequency.value = 880
		gain.gain.setValueAtTime(0.0001, start)
		gain.gain.exponentialRampToValueAtTime(0.04, start + 0.02)
		gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.18)
		osc.connect(gain)
		gain.connect(ctx.destination)
		osc.start(start)
		osc.stop(start + 0.2)
		osc.onended = () => {
			Promise.resolve(typeof ctx.close === "function" ? ctx.close() : null).catch(() => {})
		}
	} catch (error) {
		console.debug(error)
	}
}

/**
 * @param {string} text
 * @returns {boolean}
 */
export function isFinishedStatus(text) {
	return /^(Done|Aborted|Errored)\./.test(text || "")
}
