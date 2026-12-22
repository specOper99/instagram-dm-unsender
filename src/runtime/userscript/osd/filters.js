/** @module filters The menu's Filters section: which messages a run may touch */

import {
	DATE_PRESETS,
	clearFilters,
	countFilters,
	presetRange,
	readDateRange,
	readKeepNewest,
	readMessageFilters,
	writeDateRange,
	writeKeepNewest,
	writeMessageFilters,
} from "../../../ui/default/run-filters.js"

export const FILTERS_STYLE = `
	#idmu-filters {
		color: white;
		font-size: 13px;
	}
	#idmu-filters summary {
		cursor: pointer;
		user-select: none;
	}
	#idmu-filters fieldset {
		display: flex;
		flex-direction: column;
		gap: 8px;
		margin: 8px 0 0;
		padding: 0;
		border: 0;
		min-width: 0;
	}
	#idmu-filters fieldset:disabled {
		opacity: 0.45;
	}
	#idmu-filters .idmu-field span {
		width: 84px;
	}
	#idmu-filters button {
		background: transparent;
		color: white;
		border: 1px solid #3a3a3a;
		border-radius: 8px;
		padding: 5px;
		font-size: 12px;
		cursor: pointer;
	}
`

/**
 * @param {Document} document
 * @param {"input"|"select"} tag
 * @param {string} id
 * @param {string} label
 * @param {string} title
 * @param {object} [props]
 * @returns {{ wrap: HTMLLabelElement, input: HTMLInputElement|HTMLSelectElement }}
 */
function createField(document, tag, id, label, title, props = {}) {
	const wrap = document.createElement("label")
	wrap.className = "idmu-field"
	wrap.title = title
	const name = document.createElement("span")
	name.textContent = label
	const input = document.createElement(tag)
	input.id = id
	Object.assign(input, props)
	wrap.append(name, input)
	return { wrap, input }
}

/**
 * @param {Document} document
 * @param {HTMLSelectElement} select
 * @param {{ id: string, label: string }[]} options
 */
function fillOptions(document, select, options) {
	for (const { id, label } of options) {
		const option = document.createElement("option")
		option.value = id
		option.textContent = label
		select.append(option)
	}
}

/**
 * @param {Document} document
 * @returns {{ element: HTMLDetailsElement, setDisabled: function(boolean): void }}
 */
export function createFilters(document) {
	const view = document.defaultView
	const count = { type: "number", min: "0", max: "9999", step: "1" }
	const preset = createField(document, "select", "idmu-date-preset", "Dates", "Fills in the two dates below. Applies to messages and reactions.")
	fillOptions(document, preset.input, [...DATE_PRESETS, { id: "custom", label: "Custom" }])
	const from = createField(document, "input", "idmu-date-from", "From", "First day to touch. Empty means from the start of the chat.", { type: "date" })
	const to = createField(document, "input", "idmu-date-to", "To", "Last day to touch, that day included. Empty means up to now. Use the same day twice for a single day.", { type: "date" })
	const only = createField(document, "input", "idmu-only-words", "Only with", "Unsend only messages with one of these words. Separate them with commas. A quoted message you replied to counts too.", { type: "text", placeholder: "word, another word" })
	const except = createField(document, "input", "idmu-except-words", "Never with", "Keep every message with one of these words. Separate them with commas.", { type: "text", placeholder: "word, another word" })
	const kind = createField(document, "select", "idmu-kind", "Type", "Media is photos, videos, voice messages, and shared posts. A message whose type can't be told is kept.")
	fillOptions(document, kind.input, [{ id: "all", label: "Everything" }, { id: "text", label: "Text only" }, { id: "media", label: "Media only" }])
	const keep = createField(document, "input", "idmu-keep-newest", "Keep newest", "Leave this many of your newest messages. 0 keeps none. Reactions ignore this.", count)
	const limit = createField(document, "input", "idmu-limit", "Stop after", "Stop once this many messages are unsent. 0 means no limit. Reactions ignore this.", count)
	const clear = document.createElement("button")
	clear.type = "button"
	clear.id = "idmu-clear-filters"
	clear.textContent = "Clear filters"

	const element = document.createElement("details")
	element.id = "idmu-filters"
	const summary = document.createElement("summary")
	const fields = document.createElement("fieldset")
	fields.append(...[preset, from, to, only, except, kind, keep, limit].map(field => field.wrap), clear)
	element.append(summary, fields)

	// A closed section must still say that something narrows the run.
	const describe = () => {
		const active = countFilters(view)
		summary.textContent = active > 0 ? `Filters (${active} on)` : "Filters"
		const range = readDateRange(view)
		const match = DATE_PRESETS.find(({ id }) => {
			const dates = presetRange(id)
			return dates.from === range.from && dates.to === range.to
		})
		preset.input.value = match ? match.id : "custom"
	}
	const showDates = () => {
		const range = readDateRange(view)
		from.input.value = range.from
		to.input.value = range.to
	}
	const showCounts = () => {
		keep.input.value = String(readKeepNewest(view))
		limit.input.value = String(readMessageFilters(view).limit)
	}
	const showAll = () => {
		const { only: onlyWords, except: exceptWords, kind: chosenKind } = readMessageFilters(view)
		showDates()
		showCounts()
		only.input.value = onlyWords
		except.input.value = exceptWords
		kind.input.value = chosenKind
		describe()
	}
	/**
	 * Saved on every keystroke, so Start never runs with a value that is on screen but not stored.
	 *
	 * @param {HTMLElement} input
	 * @param {function(): void} save
	 */
	const onEdit = (input, save) => {
		for (const type of ["input", "change"]) {
			input.addEventListener(type, () => {
				save()
				describe()
			})
		}
	}
	// The date fields are not written back while someone types: that would wipe a half-typed year.
	const saveDates = () => writeDateRange(view, { from: from.input.value, to: to.input.value })
	onEdit(from.input, saveDates)
	onEdit(to.input, saveDates)
	onEdit(only.input, () => writeMessageFilters(view, { only: only.input.value }))
	onEdit(except.input, () => writeMessageFilters(view, { except: except.input.value }))
	onEdit(kind.input, () => writeMessageFilters(view, { kind: kind.input.value }))
	onEdit(keep.input, () => writeKeepNewest(view, keep.input.value))
	onEdit(limit.input, () => writeMessageFilters(view, { limit: limit.input.value }))
	keep.input.addEventListener("change", showCounts)
	limit.input.addEventListener("change", showCounts)
	preset.input.addEventListener("change", () => {
		if (preset.input.value !== "custom") {
			writeDateRange(view, presetRange(preset.input.value))
			showDates()
		}
	})
	clear.addEventListener("click", () => {
		clearFilters(view)
		showAll()
	})
	// Instagram moves typing into its own message box.
	for (const type of ["keydown", "keypress", "keyup"]) {
		fields.addEventListener(type, event => event.stopPropagation())
	}
	showAll()
	element.open = countFilters(view) > 0
	return {
		element,
		setDisabled(disabled) {
			fields.disabled = disabled
		},
	}
}
