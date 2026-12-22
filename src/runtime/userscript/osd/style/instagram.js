/** @module instagram Helpers to mimick Instagram's look and feel */

export const BUTTON_STYLE = {
	"PRIMARY": "primary",
	"SECONDARY": "secondary",
}

/**
 *
 * @param {HTMLButtonElement} buttonElement
 * @param {string}            styleName
 */
export function applyButtonStyle(buttonElement, styleName) {
	buttonElement.style.fontSize = "var(--system-14-font-size)"
	buttonElement.style.color = "white"
	buttonElement.style.border = "0px"
	buttonElement.style.borderRadius = "8px"
	buttonElement.style.padding = "8px"
	buttonElement.style.fontWeight = "bold"
	buttonElement.style.cursor = "pointer"
	buttonElement.style.lineHeight = "var(--system-14-line-height)"
	// Solid fallback stays if Instagram no longer defines --ig-primary-button.
	buttonElement.style.backgroundColor = "#4A5DF9"
	if(styleName) {
		buttonElement.style.backgroundColor = `rgb(var(--ig-${styleName}-button, 74, 93, 249))`
	}
}
