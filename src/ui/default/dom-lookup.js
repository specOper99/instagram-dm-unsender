/** @module dom-lookup Utils module for looking up elements on the default UI */

import { waitForElement } from "../../dom/async-events.js"
import { hasOwnBubble, rowBody, rowKey } from "./row-content.js"

/**
 * @param {Element} element
 * @param {Window} window
 * @returns {boolean}
 */
function isOverflowY(element, window) {
	const style = window.getComputedStyle(element)
	return style.overflowY === "auto" || style.overflowY === "scroll" || style.overflowY === "overlay"
}

/**
 * Thread pane large enough to hold messages. Short threads still count:
 * overflow can be auto while scrollHeight equals clientHeight.
 *
 * @param {Element} element
 * @param {Window} window
 * @returns {boolean}
 */
function isMessagesScrollable(element, window) {
	if (!element || element.nodeType !== 1 || !isOverflowY(element, window)) {
		return false
	}
	const rect = element.getBoundingClientRect()
	if (rect.width < 200 || rect.height < 120) {
		return false
	}
	return element.scrollHeight >= element.clientHeight
}

/**
 * @param {Element} element
 * @param {DOMRect} composerRect
 * @returns {boolean}
 */
function isAlignedWithComposer(element, composerRect) {
	const rect = element.getBoundingClientRect()
	const sameColumn = Math.abs(rect.left - composerRect.left) <= 80
		&& Math.abs(rect.right - composerRect.right) <= 80
	const aboveComposer = rect.bottom <= composerRect.top + 10
	return sameColumn && aboveComposer
}

/**
 * The composer is the stable landmark in the open thread. Its label changes
 * with locale; contenteditable + textbox does not.
 *
 * @param {Document} doc
 * @returns {Element|null}
 */
function findComposer(doc) {
	const selectors = [
		"[contenteditable=true][aria-label^='Message ']",
		"[contenteditable=true][role=textbox]",
		"[contenteditable=true][aria-label]",
	]
	for (const selector of selectors) {
		const composer = doc.querySelector(selector)
		if (composer) {
			return composer
		}
	}
	return null
}

/**
 * @param {Element} composer
 * @param {Window} window
 * @returns {Element|null}
 */
function findMessagesScrollableNearby(composer, window) {
	const composerRect = composer.getBoundingClientRect()
	let best = null
	let bestArea = 0
	let cursor = composer.parentElement
	let searched = composer
	while (cursor && cursor !== composer.ownerDocument.body && !best) {
		for (const element of cursor.querySelectorAll("div")) {
			if (searched.contains(element) || element.contains(composer)) {
				continue
			}
			if (!isMessagesScrollable(element, window) || !isAlignedWithComposer(element, composerRect)) {
				continue
			}
			const rect = element.getBoundingClientRect()
			const area = rect.width * rect.height
			if (area > bestArea) {
				best = element
				bestArea = area
			}
		}
		searched = cursor
		cursor = cursor.parentElement
	}
	return best
}

/**
 * @param {Element} element
 * @param {Window} window
 * @returns {HTMLDivElement|null}
 */
function findScrollableElement(element, window) {
	if (isOverflowY(element, window) && element.scrollHeight > element.clientHeight) {
		return element
	}
	return findScrollableChild(element, window)
}

const wrapperCache = new WeakMap()

/**
 * The search walks much of the page, and the menu asks twice a second.
 * Reuse the answer while that element is still the open thread.
 *
 * @param {Window} window
 * @returns {HTMLDivElement|null}
 */
export function findMessagesWrapper(window) {
	const doc = window.document
	const path = window.location.pathname
	const cached = wrapperCache.get(doc)
	if (cached && cached.path === path && cached.root.isConnected && isOverflowY(cached.root, window)) {
		return cached.root
	}
	const root = searchMessagesWrapper(window)
	if (root) {
		wrapperCache.set(doc, { path, root })
	} else {
		wrapperCache.delete(doc)
	}
	return root
}

/**
 * Finds the scrollable messages container inside the conversation panel.
 * Instagram has dropped role="grid" and, on current web, data-pagelet="IGDMessagesList".
 * Try the old pagelet, then a thread aria-label, then the scroll area above the composer.
 *
 * @param {Window} window
 * @returns {HTMLDivElement|null}
 */
function searchMessagesWrapper(window) {
	const doc = window.document
	const pagelet = doc.querySelector("[data-pagelet='IGDMessagesList'], [data-pagelet^='IGDMessageList'], [data-pagelet^='IGDMessages']")
	if (pagelet) {
		const scrollable = findScrollableElement(pagelet, window)
		if (scrollable) {
			return scrollable
		}
	}

	const ariaSelectors = [
		"[aria-label^='Messages in conversation with']",
		"[aria-label^='Conversation with ']",
		"[aria-label^='Thread with ']",
	]
	for (const selector of ariaSelectors) {
		const conversation = doc.querySelector(selector)
		if (!conversation) {
			continue
		}
		const scrollable = findScrollableElement(conversation, window)
		if (scrollable) {
			return scrollable
		}
	}

	const composer = findComposer(doc)
	if (!composer) {
		return null
	}
	return findMessagesScrollableNearby(composer, window)
}

/**
 * Name shown on the open thread, so a run is not started on the wrong chat.
 *
 * @param {Window} window
 * @returns {string}
 */
export function threadTitle(window) {
	const doc = window.document
	const labelled = doc.querySelector("[aria-label^='Messages in conversation with'], [aria-label^='Conversation with '], [aria-label^='Thread with ']")
	if (labelled) {
		const name = (labelled.getAttribute("aria-label") || "")
			.replace(/^Messages in conversation with\s+/i, "")
			.replace(/^Conversation with\s+/i, "")
			.replace(/^Thread with\s+/i, "")
			.trim()
		if (name) {
			return name
		}
	}
	const composer = findComposer(doc)
	if (composer) {
		const label = (composer.getAttribute("aria-label") || "").trim()
		const messageTo = label.match(/^Message\s+(.+)$/i)
		if (messageTo && messageTo[1] && !/^(message|\.\.\.)$/i.test(messageTo[1])) {
			return messageTo[1].trim()
		}
		const heading = headingAbove(composer)
		if (heading) {
			return heading
		}
	}
	return "This chat"
}

/**
 * @param {Element} composer
 * @returns {string}
 */
function headingAbove(composer) {
	let cursor = composer
	let hops = 0
	while (cursor && hops < 6) {
		let sibling = cursor.previousElementSibling
		while (sibling) {
			const heading = sibling.matches("h1, h2, [role='heading']")
				? sibling
				: sibling.querySelector("h1, h2, [role='heading']")
			const line = headingLine(heading)
			if (line) {
				return line
			}
			sibling = sibling.previousElementSibling
		}
		cursor = cursor.parentElement
		hops++
	}
	return ""
}

/**
 * @param {Element|null} heading
 * @returns {string}
 */
function headingLine(heading) {
	if (!heading) {
		return ""
	}
	const line = (heading.textContent || "")
		.replace(/\bactive now\b/ig, "")
		.replace(/\s+/g, " ")
		.trim()
	if (!line || line.length > 60) {
		return ""
	}
	if (/^(instagram|messages|message|requests|chats)$/i.test(line)) {
		return ""
	}
	return line
}

/**
 * Recursively finds the first scrollable descendant of a given element.
 *
 * @param {Element} parent
 * @param {Window} window
 * @returns {HTMLDivElement|null}
 */
export function findScrollableChild(parent, window) {
	for (const child of parent.children) {
		const style = window.getComputedStyle(child)
		if (
			(style.overflowY === "auto" || style.overflowY === "scroll") &&
			child.scrollHeight > child.clientHeight
		) {
			return child
		}
		const found = findScrollableChild(child, window)
		if (found) {
			return found
		}
	}
	return null
}

const listCache = new WeakMap()
const LIST_DEPTH = 6

/**
 * Returns the inner container that holds individual message row divs.
 * Traverses wrapper layers to find the div with the most children (the message list).
 *
 * @param {Element} scrollable
 * @returns {HTMLDivElement}
 */
export function getMessagesInnerContainer(scrollable) {
	const cached = listCache.get(scrollable)
	// A handful of children may be a card, not the list. Search again until the thread has filled in.
	if (cached && cached.childElementCount >= 12 && scrollable.contains(cached)) {
		return cached
	}
	const list = searchInnerContainer(scrollable)
	listCache.set(scrollable, list)
	return list
}

/**
 * @param {Element} scrollable
 * @returns {HTMLDivElement}
 */
function searchInnerContainer(scrollable) {
	const rows = scrollable.querySelectorAll("[role=row]")
	if (rows.length >= 2) {
		// Each row can sit in its own wrapper, so take the element that holds the first and the last one.
		let parent = rows[0].parentElement
		while (parent && parent !== scrollable && !parent.contains(rows[rows.length - 1])) {
			parent = parent.parentElement
		}
		if (parent && scrollable.contains(parent)) {
			return parent
		}
	}

	// Instagram wraps messages in several nested divs.
	// The list has the most direct children, and it is as wide as the pane. A share card is not.
	const composer = scrollable.querySelector("[contenteditable=true]")
	const paneWidth = scrollable.getBoundingClientRect().width || 0
	let best = scrollable
	let bestCount = scrollable.children.length

	function search(el, depth) {
		if (depth > LIST_DEPTH) return
		for (const child of el.children) {
			if (composer && child.contains(composer)) {
				continue
			}
			if (child.children.length > bestCount && (!paneWidth || child.getBoundingClientRect().width >= paneWidth * 0.8)) {
				best = child
				bestCount = child.children.length
			}
			search(child, depth + 1)
		}
	}

	search(scrollable, 0)
	return best
}

/**
 * Rows inside the pane, newest first. The newest message is always the lowest one on screen,
 * whatever order Instagram keeps in the DOM.
 * Boxes are read before anything else, so rows that are off screen cost nothing more.
 *
 * @param {Element} root
 * @param {Window} window
 * @param {number} [margin=0] Extra distance above and below the pane
 * @returns {Element[]}
 */
export function rowsOnScreen(root, window, margin = 0) {
	const inner = getMessagesInnerContainer(root)
	const viewHeight = window.innerHeight || 0
	const box = root.getBoundingClientRect()
	const paned = box.height > 80 && box.width > 80
	const from = (paned ? Math.max(0, box.top + 1) : 0) - margin
	const to = (paned ? Math.min(viewHeight || Infinity, box.bottom - 1) : viewHeight || Infinity) + margin
	const found = []
	for (const row of inner.children) {
		const rect = row.getBoundingClientRect()
		if (!rect.height) {
			continue
		}
		const top = Number.isFinite(rect.top) ? rect.top : rect.y
		const bottom = top + rect.height
		if (Number.isFinite(top) && bottom > from && top < to) {
			found.push({ row, bottom })
		}
	}
	return found.sort((a, b) => b.bottom - a.bottom).map(({ row }) => row)
}

/**
 * Rows on screen plus one margin of rows around it. Every row when the page has no layout.
 *
 * @param {Element} root
 * @param {Window} window
 * @returns {Element[]}
 */
export function rowsNearScreen(root, window) {
	const height = root.getBoundingClientRect().height
	if (!height) {
		return [...getMessagesInnerContainer(root).children]
	}
	return rowsOnScreen(root, window, height)
}

/**
 * The row is gone, or Instagram replaced it with the unsent placeholder.
 *
 * @param {Element} row
 * @returns {boolean}
 */
export function isRowCleared(row) {
	if (!row || !row.isConnected) {
		return true
	}
	const compact = (row.textContent || "").replace(/\s+/g, " ").trim().toLocaleLowerCase()
	return compact === "you unsent a message" || compact.startsWith("you unsent ")
}

/**
 * Which message a row shows. Hover buttons, badges, and date separators around it do not count:
 * they change while the message stays the same, and a marker lost that way unsends a kept message.
 *
 * @param {Element} element
 * @returns {string}
 */
export function rowMarkerSignature(element) {
	const { text, media } = rowBody(element)
	const time = element.querySelector("time[datetime]")
	return [rowKey(element), text.slice(0, 80), media.join(","), time ? time.getAttribute("datetime") : ""].join("|")
}

/**
 * @param {Element} element
 */
export function stampRowMarker(element) {
	element.setAttribute("data-idmu-sig", rowMarkerSignature(element))
}

/**
 * Instagram recycles row nodes. A marker from the previous message must not stick.
 *
 * @param {Element} element
 */
export function releaseStaleRowMarkers(element) {
	const marked = element.hasAttribute("data-idmu-ignore")
		|| element.hasAttribute("data-idmu-unsent")
		|| element.hasAttribute("data-idmu-keep")
		|| element.hasAttribute("data-idmu-reaction-done")
		|| element.hasAttribute("data-idmu-reaction-refused")
	if (!marked) {
		return
	}
	const current = rowMarkerSignature(element)
	const stamped = element.hasAttribute("data-idmu-sig")
	if (stamped && element.getAttribute("data-idmu-sig") === current) {
		return
	}
	element.removeAttribute("data-idmu-ignore")
	element.removeAttribute("data-idmu-unsent")
	element.removeAttribute("data-idmu-keep")
	element.removeAttribute("data-idmu-tries")
	if (stamped) {
		element.removeAttribute("data-idmu-reaction-done")
		element.removeAttribute("data-idmu-reaction-refused")
		element.removeAttribute("data-idmu-sig")
	}
}


/**
 * Determines whether a message element was sent by the current user.
 * A flex-end bubble is ours. A left-aligned sibling does not cancel that.
 *
 * @param {Element} element
 * @param {Window} window
 * @returns {boolean}
 */
export function isSentByCurrentUser(element, window) {
	const compact = (element.textContent || "").replace(/\s+/g, " ").trim().toLocaleLowerCase()
	if (
		compact === "seen"
		|| compact === "active now"
		|| compact === "you unsent a message"
		|| compact.startsWith("you unsent ")
	) {
		return false
	}
	return hasOwnBubble(element, window)
}

/**
 * True when the newest messages sit at scrollTop 0 and older ones are at negative values.
 * Only the scrolling element decides that. A reversed list inside a normal scroller still counts from the top.
 *
 * @param {Element} root
 * @param {Window} window
 * @returns {boolean}
 */
export function isThreadReversed(root, window) {
	if (!root) {
		return false
	}
	if (window.getComputedStyle(root).flexDirection === "column-reverse" || root.scrollTop < 0) {
		return true
	}
	if (root.scrollTop > 0 || window.getComputedStyle(getMessagesInnerContainer(root)).flexDirection !== "column-reverse") {
		return false
	}
	// At 0 both are possible. Only a reversed scroller accepts a negative value.
	root.scrollTop = -1
	const reversed = root.scrollTop < 0
	root.scrollTop = 0
	return reversed
}

/**
 * Own messages currently inside the thread pane. Does not mark them processed.
 *
 * @param {Element} root
 * @param {Window} window
 * @returns {number}
 */
export function countOwnMessagesOnScreen(root, window) {
	return rowsOnScreen(root, window)
		.filter(row => !row.hasAttribute("data-idmu-unsent") && isSentByCurrentUser(row, window))
		.length
}

/**
 * Gets the first visible message sent by the current user that hasn't been processed yet.
 *
 * @param {Element} root - The scrollable messages wrapper
 * @param {AbortController} abortController
 * @param {Window} window
 * @param {WeakSet<Element>} [passedOver] Rows to leave for a later pass
 * @returns {Element|undefined}
 */
export function getFirstVisibleMessage(root, abortController, window, passedOver) {
	for (const row of rowsOnScreen(root, window)) {
		if (abortController.signal.aborted) {
			return
		}
		releaseStaleRowMarkers(row)
		if (row.hasAttribute("data-idmu-ignore") || row.hasAttribute("data-idmu-keep") || row.hasAttribute("data-idmu-unsent") || passedOver?.has(row)) {
			continue
		}
		// Current Instagram rows often have no role=none / role=presentation.
		const hasMessageContent = (row.textContent || "").trim().length > 0
			|| row.querySelector("[role=none], [role=presentation], [role=row], [role=gridcell], img, video")
		if (!hasMessageContent || !isSentByCurrentUser(row, window)) {
			continue
		}
		row.setAttribute("data-idmu-ignore", "")
		stampRowMarker(row)
		return row
	}
}

/**
 * Scrolls to top to trigger loading of older messages.
 * Handles both normal and column-reverse layouts.
 *
 * In column-reverse (Instagram's current layout):
 *   scrollTop=0 is the BOTTOM (newest messages)
 *   scrollTop=-(scrollHeight-clientHeight) is the TOP (oldest messages)
 *
 * @param {Element} root
 * @param {AbortController} abortController
 * @returns {Promise<boolean>}
 */
export async function loadMoreMessages(root, abortController) {
	console.debug("loadMoreMessages looking for loader... ")
	const scrollAbortController = new AbortController()
	let findLoaderTimeout
	let resolveTimeout
	const abortHandler = () => {
		scrollAbortController.abort("abortHandler was aborted")
		clearTimeout(findLoaderTimeout)
		if (resolveTimeout) {
			resolveTimeout()
		}
	}
	abortController.signal.addEventListener("abort", abortHandler)

	// Detect column-reverse layout
	const style = root.ownerDocument.defaultView.getComputedStyle(root)
	const isReversed = style.flexDirection === "column-reverse"
	// In column-reverse, "scroll to top" means most negative scrollTop
	const scrollToTopValue = isReversed
		? -(root.scrollHeight - root.clientHeight)
		: 0
	// In column-reverse, "at top" means scrollTop is at or near minimum
	const isAtTop = () => isReversed
		? root.scrollTop <= scrollToTopValue + 5
		: root.scrollTop === 0

	const beforeScroll = root.scrollTop
	const beforeHeight = root.scrollHeight
	root.scrollTop = scrollToTopValue

	// Helper: find a visible loader within the scrollable root's viewport
	const findVisibleLoader = () => {
		const bars = root.querySelectorAll("[role=progressbar]")
		for (const bar of bars) {
			const rect = bar.getBoundingClientRect()
			const rootRect = root.getBoundingClientRect()
			// Must be within root's horizontal+vertical bounds and have dimensions
			if (rect.height > 0 && rect.y >= rootRect.y - 100 && rect.y <= rootRect.y + rootRect.height + 100) {
				return bar
			}
		}
		return null
	}

	// Short chat: everything fits in viewport, nothing to load
	const noScrollNeeded = isReversed
		? beforeScroll === 0 && root.scrollHeight <= root.clientHeight + 50
		: beforeScroll === 0 && root.scrollHeight <= root.clientHeight + 50
	if (noScrollNeeded) {
		console.debug("loadMoreMessages: chat fits in viewport, marking as done")
		abortController.signal.removeEventListener("abort", abortHandler)
		return true
	}

	// Already at top after scrolling: wait briefly for new content, then check
	if (isAtTop()) {
		// Give Instagram a moment to start loading older messages
		await new Promise(resolve => setTimeout(resolve, 500))

		// Check if a visible loader appeared
		const loader = findVisibleLoader()
		if (loader) {
			console.debug("loadMoreMessages: Found visible loader after scroll; waiting for removal (max 5s)")
			await Promise.race([
				waitForElement(root, () => findVisibleLoader() === null, abortController),
				new Promise(resolve => setTimeout(resolve, 5000))
			])
			abortController.signal.removeEventListener("abort", abortHandler)
			const grew = root.scrollHeight > beforeHeight
			console.debug(`loadMoreMessages: loader phase done, content ${grew ? "grew" : "did not grow"}`)
			return !grew
		}

		// No loader appeared — check if scrollHeight grew (new content loaded without spinner)
		const grew = root.scrollHeight > beforeHeight
		if (!grew) {
			console.debug("loadMoreMessages: at top, no loader, no new content — reached last page")
			abortController.signal.removeEventListener("abort", abortHandler)
			return true
		}
	}

	// Fallback: wait for progressbar to appear (with shorter timeout)
	let loadingElement
	try {
		loadingElement = await Promise.race([
			waitForElement(root, () => {
				if (findVisibleLoader() === null) {
					root.scrollTop = scrollToTopValue
				}
				return findVisibleLoader()
			}, scrollAbortController),
			new Promise(resolve => {
				resolveTimeout = resolve
				findLoaderTimeout = setTimeout(() => {
					resolve()
				}, 3000)
			})
		])
	} catch (ex) {
		console.error(ex)
	}
	scrollAbortController.abort("Scrolling took too much time. Timeout after 10s")
	abortController.signal.removeEventListener("abort", abortHandler)
	clearTimeout(findLoaderTimeout)
	if (loadingElement && loadingElement !== true) {
		console.debug("loadMoreMessages: Found loader; Stand-by until it is removed (max 5s)")
		await Promise.race([
			waitForElement(root, () => findVisibleLoader() === null, abortController),
			new Promise(resolve => setTimeout(resolve, 5000))
		])
	}
	const atTop = isAtTop()
	console.debug(`loadMoreMessages: scrollTop is ${root.scrollTop} — ${atTop ? "reached last page" : "not last page"}`)
	return atTop
}
