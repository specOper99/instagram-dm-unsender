export {
	UNSEND_TEXT_VARIANTS,
	LABEL_PATTERNS,
	isNoticeText,
	matchesUnsendLabel
}

/** Locale-independent patterns for the "Unsend" menu item */
const UNSEND_TEXT_VARIANTS = [
	"unsend",              // English
	"annulla invio",       // Italian
	"retirar",             // Portuguese
	"deshacer",            // Spanish
	"anular envío",        // Spanish
	"anular envio",
	"retirer",             // French
	"annuler l'envoi",     // French
	"zurücknehmen",        // German
	"إلغاء الإرسال",       // Arabic
	"التراجع عن الإرسال",  // Arabic
	"gönderimi geri al",   // Turkish
	"batalkan pengiriman", // Indonesian
	"отменить отправку",   // Russian
]

/**
 * @param {string} text
 * @returns {boolean}
 */
const MESSAGE_WORD = /^(message|mensaje|mensagem|messaggio|nachricht|pesan|mesaj|сообщение|رسالة)$/u

/**
 * Exact unsend phrase, or that phrase plus the word "message".
 * A longer string is not a match, so a container of the whole menu cannot pass.
 *
 * @param {string} text
 * @returns {boolean}
 */
function matchesUnsendLabel(text) {
	const normalized = String(text || "").replace(/\s+/g, " ").trim().toLocaleLowerCase()
	if (!normalized || normalized.length > 80) {
		return false
	}
	return UNSEND_TEXT_VARIANTS.some(variant => {
		if (normalized === variant) {
			return true
		}
		if (!normalized.startsWith(`${variant} `)) {
			return false
		}
		return MESSAGE_WORD.test(normalized.slice(variant.length).trim())
	})
}

/** Represents the description text that is associated with the "..." button that reveals the actions menu */
const LABEL_PATTERNS = [
	"[aria-label^='See more options for message']",
	"[aria-label*='more options']",
	"[aria-label*='Message actions']",
	"[aria-label*='message actions']",
	"[aria-label*='More actions']",
	"[aria-label*='Altre opzioni']",
	"[aria-label*='opzioni']",
	"[aria-label*='opciones']",
]

const CALL = "(?:(?:audio|video|voice|group) )*(?:call|video chat|audio chat)"
const CALL_TAIL = "(?:[\\s.,·•]*(?:call (?:back|again)|\\d{1,2}:\\d{2}(?::\\d{2})?(?: ?[ap]m)?|\\d+ ?(?:s|m|h|secs?|mins?|hours?|seconds?|minutes?)))*[.]?"

/** Lines Instagram adds to a chat by itself. The whole line has to match, so a sentence about a call does not. */
const NOTICE_PATTERNS = [
	new RegExp(`^.{1,60}? (?:started|missed|joined|left|ended|declined) (?:an?|the|your) ${CALL}${CALL_TAIL}$`, "i"),
	new RegExp(`^(?:missed ${CALL}|${CALL} (?:started|ended|missed|declined)|(?:(?:audio|video|voice|group) )+call)(?: from .{1,60}?)?${CALL_TAIL}$`, "i"),
	/^.{1,60}? (?:took|captured) a (?:screenshot|screen ?recording)(?: of .{1,60})?[.]?$/i,
	/^.{1,60}? (?:screen[- ]?recorded|recorded the screen)(?: .{1,40})?[.]?$/i,
	/^.{1,60}? (?:turned (?:on|off) (?:vanish mode|disappearing messages)|changed the (?:theme|chat theme|group photo|quick reaction)|named the group|set (?:the|your|his|her|their|own) .{0,40}nickname)(?: .{1,60})?[.]?$/i,
	// The wording is not documented, so any line that names the game counts. The caller checks that nobody typed it.
	/^.{0,80}\bemoji[- ]?pong\b.{0,80}$/i,
	/^.{0,60}(?:بدأت? مكالمة|بدأ مكالمة|انتهت (?:ال)?مكالمة|(?:ال)?مكالمة .{0,12}(?:انتهت|فائتة)|لقطة (?:ل)?(?:ال)?شاشة).{0,40}$/u,
]

/**
 * A call that started or ended, a screenshot, a theme change, an emoji pong score.
 *
 * @param {string} text
 * @returns {boolean}
 */
function isNoticeText(text) {
	const line = String(text || "").replace(/\s+/g, " ").trim()
	return NOTICE_PATTERNS.some(pattern => pattern.test(line))
}
