/** @module menu IDMU's main menu */

/**
 * @param {Document} document
 * @returns {HTMLButtonElement}
 */
export function createMenuElement(document) {
	const menuElement = document.createElement("div")
	menuElement.id = "idmu-menu"
	menuElement.style.top = "12px"
	menuElement.style.right = "16px"
	menuElement.style.position = "fixed"
	menuElement.style.zIndex = "2147483001"
	menuElement.style.display = "flex"
	menuElement.style.flexDirection = "column"
	menuElement.style.alignItems = "stretch"
	menuElement.style.gap = "8px"
	menuElement.style.width = "260px"
	menuElement.style.maxHeight = "calc(100vh - 44px)"
	menuElement.style.overflowY = "auto"
	menuElement.style.padding = "10px"
	menuElement.style.borderRadius = "16px"
	menuElement.style.background = "rgba(0, 0, 0, 0.78)"
	menuElement.style.boxShadow = "0 8px 28px rgba(0,0,0,0.35)"
	return menuElement
}
