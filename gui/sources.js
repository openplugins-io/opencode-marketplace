"use strict"

const ui = require("@opencode/ui")
const state = require("./state")
const copy = require("./copy")

const MUTED = Object.freeze({
  size: 12,
  lineHeight: 18,
  color: "text-weak",
  wrap: true,
})

const BODY = Object.freeze({
  size: 13,
  lineHeight: 20,
  color: "text-base",
  wrap: true,
})

const TITLE = Object.freeze({
  size: 15,
  weight: "semibold",
  lineHeight: 22,
  color: "text-strong",
  wrap: true,
})

const SECTION_TITLE = Object.freeze({
  size: 14,
  weight: "semibold",
  lineHeight: 20,
  color: "text-strong",
  wrap: true,
})

const DANGER = Object.freeze({
  size: 12,
  lineHeight: 18,
  color: "status-danger-strong",
  wrap: true,
})

function kindLabel(kind) {
  if (kind === "github") return copy.sourceKindGithub
  if (kind === "url") return copy.sourceKindUrl
  if (kind === "local") return copy.sourceKindLocal
  return "Source"
}

function sourceName(source) {
  if (typeof source.displayName === "string" && source.displayName.trim() !== "") {
    return source.displayName.trim()
  }
  if (typeof source.input === "string" && source.input.trim() !== "") return source.input.trim()
  return source.id
}

function sourceCard(source, model, actions) {
  const busy = model.busy !== undefined || model.loading
  const refreshing = model.busy === `refresh:${source.id}`
  const removing = model.busy === `remove:${source.id}`
  const hasError = typeof source.error === "string" && source.error.trim() !== ""
  const fetchedAt =
    typeof source.fetchedAt === "string" ? copy.formatFetchedAt(source.fetchedAt) : copy.never
  const status = state.sourceStatus(source)
  const kind = kindLabel(source.kind)
  const inputText =
    typeof source.input === "string" && source.input.trim() !== ""
      ? source.input.trim()
      : source.id

  const children = [
    ui.row(
      { key: `source-header:${source.id}`, w: "full", gap: 8, align: "center", wrap: true },
      [
        ui.text(sourceName(source), {
          key: `source-title:${source.id}`,
          ...TITLE,
          grow: 1,
          minW: 0,
        }),
        ui.badge({
          key: `source-kind-badge:${source.id}`,
          text: kind,
          variant: "neutral",
        }),
      ],
    ),
    ui.text(inputText, {
      key: `source-input:${source.id}`,
      ...MUTED,
      mono: true,
      selectable: true,
    }),
  ]

  if (typeof source.description === "string" && source.description.trim() !== "") {
    children.push(
      ui.text(source.description.trim(), {
        key: `source-description:${source.id}`,
        ...BODY,
      }),
    )
  }

  children.push(
    ui.row(
      { key: `source-status:${source.id}`, w: "full", gap: 8, align: "center", wrap: true },
      [
        ...(hasError
          ? []
          : [
              ui.text(status, {
                key: `source-status-text:${source.id}`,
                ...MUTED,
              }),
            ]),
        ui.text(`${copy.lastFetched}: ${fetchedAt}`, {
          key: `source-fetched:${source.id}`,
          ...MUTED,
        }),
      ],
    ),
  )

  if (hasError) {
    children.push(
      ui.text(source.error, {
        key: `source-error:${source.id}`,
        ...DANGER,
        role: "alert",
        selectable: true,
      }),
    )
  }

  children.push(
    ui.row(
      { key: `source-actions:${source.id}`, w: "full", gap: 8, align: "center", wrap: true },
      [
        ui.button({
          key: `source-refresh:${source.id}`,
          text: copy.refresh,
          variant: "neutral",
          size: "small",
          icon: "refresh",
          loading: refreshing,
          disabled: busy,
          onPress: () => {
            void actions.refreshSource(source)
          },
        }),
        ui.button({
          key: `source-remove:${source.id}`,
          text: copy.remove,
          variant: "danger",
          size: "small",
          icon: "trash",
          loading: removing,
          disabled: busy,
          onPress: () => {
            void actions.removeSource(source)
          },
        }),
      ],
    ),
  )

  return ui.col(
    {
      key: `source-card:${source.id}`,
      w: "full",
      gap: 8,
      px: 14,
      py: 12,
      fill: "surface-1",
      border: "border-weak",
      borderWidth: 0.5,
      radius: 8,
    },
    children,
  )
}

function addForm(model, actions) {
  const busy = model.busy !== undefined || model.loading
  const adding = model.busy === "add"
  const editor = model.sourceEditor
  const value = editor ? editor.Text().trim() : ""

  const children = [
    ui.text(copy.addSourceTitle, {
      key: "source-add-title",
      ...SECTION_TITLE,
    }),
    ui.text(copy.addSourceDescription, {
      key: "source-add-description",
      ...BODY,
    }),
    ui.row(
      { key: "source-add-row", w: "full", gap: 8, align: "end", wrap: true },
      [
        ui.field({
          key: "source-add-field",
          editor,
          label: copy.addSourceFieldLabel,
          placeholder: copy.addSourcePlaceholder,
          grow: 1,
          minW: 220,
          disabled: busy,
          clearable: true,
          onSubmit: () => {
            void actions.addSource()
          },
        }),
        ui.button({
          key: "source-add-button",
          text: copy.addSourceButton,
          variant: "primary",
          size: "small",
          icon: "plus",
          loading: adding,
          disabled: busy || value === "",
          onPress: () => {
            void actions.addSource()
          },
        }),
      ],
    ),
    ui.text(copy.addSourceExamples, {
      key: "source-add-examples",
      ...MUTED,
    }),
  ]

  if (model.addError) {
    children.push(
      ui.text(model.addError, {
        key: "source-add-error",
        ...DANGER,
        role: "alert",
        selectable: true,
      }),
    )
  }

  return ui.col(
    {
      key: "source-add",
      w: "full",
      gap: 8,
      px: 14,
      py: 12,
      fill: "surface-1",
      border: "border-weak",
      borderWidth: 0.5,
      radius: 8,
    },
    children,
  )
}

function loadingRow() {
  return ui.row(
    { key: "sources-loading", w: "full", gap: 8, align: "center", px: 4, py: 12 },
    [
      ui.loader({ key: "sources-loader", size: 16 }),
      ui.text(copy.loading, { key: "sources-loading-text", ...MUTED }),
    ],
  )
}

function emptyState(key, title, description) {
  const children = [
    ui.text(title, {
      key: `${key}-title`,
      ...TITLE,
      textAlign: "center",
    }),
    ui.text(description, {
      key: `${key}-description`,
      ...MUTED,
      textAlign: "center",
      maxW: 460,
    }),
  ]
  return ui.col(
    {
      key,
      w: "full",
      gap: 8,
      px: 16,
      py: 24,
      align: "center",
      fill: "surface-1",
      border: "border-weak",
      borderWidth: 0.5,
      radius: 8,
    },
    children,
  )
}

function render(model, actions) {
  if (!model.catalog && (model.loading || !model.error)) return loadingRow()

  const catalog = model.catalog
  if (!catalog) {
    return ui.col(
      { key: "sources-unavailable", w: "full", gap: 12 },
      [
        emptyState("sources-no-data", copy.noCatalogData, copy.loadErrorTitle),
        ui.button({
          key: "sources-retry",
          text: copy.retry,
          variant: "neutral",
          size: "small",
          icon: "refresh",
          onPress: () => {
            void actions.reload()
          },
        }),
      ],
    )
  }

  const sources = Array.isArray(catalog.sources) ? catalog.sources : []
  const busy = model.busy !== undefined || model.loading
  const refreshingAll = model.busy === "refresh"

  const header = ui.row(
    { key: "sources-header", w: "full", gap: 8, align: "center", wrap: true },
    [
      ui.text(copy.sourcesHeading, {
        key: "sources-heading",
        ...SECTION_TITLE,
        grow: 1,
      }),
      ui.button({
        key: "sources-refresh-all",
        text: copy.refreshAll,
        variant: "neutral",
        size: "small",
        icon: "refresh",
        loading: refreshingAll,
        disabled: busy,
        onPress: () => {
          void actions.refreshAll()
        },
      }),
    ],
  )

  const children = [header, addForm(model, actions)]

  if (sources.length === 0) {
    children.push(
      emptyState("sources-empty", copy.sourcesEmptyTitle, copy.sourcesEmptyDescription),
    )
  } else {
    children.push(
      ui.col(
        { key: "sources-list", w: "full", gap: 8 },
        sources.map((source) => sourceCard(source, model, actions)),
      ),
      ui.text(copy.removeSourceHint, {
        key: "sources-remove-hint",
        ...MUTED,
      }),
    )
  }

  return ui.col({ key: "marketplace-sources", w: "full", gap: 12 }, children)
}

module.exports = {
  render,
  kindLabel,
}
