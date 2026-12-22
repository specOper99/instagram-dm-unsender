export {
	UNSEND_TEXT_VARIANTS,
	LABEL_PATTERNS,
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

