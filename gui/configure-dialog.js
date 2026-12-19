"use strict"

const ui = require("@opencode/ui")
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

const ERROR_TEXT = Object.freeze({
  size: 12,
  lineHeight: 18,
  color: "status-danger-strong",
  wrap: true,
})

const LABEL = Object.freeze({
  size: 13,
  lineHeight: 20,
  weight: "semibold",
  color: "text-strong",
  wrap: true,
})

function fieldPlaceholder(field, status) {
  if (field.type !== "secret") return undefined
  if (status && Array.isArray(status.saved) && status.saved.includes(field.name)) {
    return copy.configureSavedPlaceholder
  }
  return copy.configureSecretPlaceholder
}

function render(_view, props) {
  const data = props && typeof props === "object" ? props : {}
  const fields = Array.isArray(data.fields) ? data.fields : []
  const editors = data.editors && typeof data.editors === "object" ? data.editors : {}
  const status = data.status && typeof data.status === "object" ? data.status : null
  const loading = data.loading === true
  const saving = data.saving === true
  const busy = loading || saving
  const error = typeof data.error === "string" && data.error.trim() !== "" ? data.error.trim() : ""
  const actions = data.actions && typeof data.actions === "object" ? data.actions : {}
  const editable = Boolean(status && status.editable === true)

  const body = [
    ui.text(copy.configureDialogIntro(data.title || "Plugin"), {
      key: "configure-dialog-intro",
      ...BODY,
    }),
  ]
  const source = copy.configureDialogSource(data.marketplaceLine, data.source)
  if (source !== "") {
    body.push(
      ui.text(source, {
        key: "configure-dialog-source",
        ...MUTED,
        selectable: true,
      }),
    )
  }
  if (loading) {
    body.push(
      ui.text(copy.configureLoading, {
        key: "configure-dialog-loading",
        ...MUTED,
      }),
    )
  }
  if (error !== "") {
    body.push(
      ui.col(
        {
          key: "configure-dialog-error",
          w: "full",
          px: 12,
          py: 10,
          radius: 8,
          border: "status-danger",
          borderWidth: 0.5,
          fill: "status-danger-bg",
          role: "alert",
        },
        [ui.text(error, { key: "configure-dialog-error-text", ...ERROR_TEXT, selectable: true })],
      ),
    )
  }
  if (status && typeof status.note === "string" && status.note.trim() !== "") {
    body.push(
      ui.text(status.note, {
        key: "configure-dialog-note",
        ...MUTED,
        selectable: true,
      }),
    )
  }
  if (status && editable) {
    for (const field of fields) {
      const editor = editors[field.name]
      if (!editor) continue
      const label = field.required ? `${field.label} *` : field.label
      const placeholder = fieldPlaceholder(field, status)
      const fieldChildren = [
        ui.text(label, {
          key: `configure-field-label:${field.name}`,
          ...LABEL,
        }),
        ui.field({
          key: `configure-field:${field.name}`,
          editor,
          label,
          secure: field.type === "secret",
          ...(placeholder ? { placeholder } : {}),
          disabled: busy,
          w: "full",
        }),
      ]
      if (typeof field.description === "string" && field.description.trim() !== "") {
        fieldChildren.push(
          ui.text(field.description, {
            key: `configure-field-description:${field.name}`,
            ...MUTED,
          }),
        )
      }
      body.push(ui.col({ key: `configure-field-group:${field.name}`, w: "full", gap: 4 }, fieldChildren))
    }
  }

  const footer = []
  if (!status && !loading) {
    footer.push(
      ui.button({
        key: "configure-dialog-retry",
        text: copy.configureRetry,
        variant: "neutral",
        size: "small",
        icon: "refresh",
        disabled: busy,
        onPress: () => {
          if (typeof actions.retry === "function") actions.retry()
        },
      }),
    )
  }
  if (status && editable) {
    footer.push(
      ui.button({
        key: "configure-dialog-save",
        text: copy.configureSave,
        variant: "primary",
        size: "small",
        loading: saving,
        disabled: busy,
        onPress: () => {
          if (typeof actions.save === "function") actions.save()
        },
      }),
    )
  }
  footer.push(
    ui.button({
      key: "configure-dialog-cancel",
      text: status && editable ? copy.configureDialogNotNow : copy.configureDialogClose,
      variant: "neutral",
      size: "small",
      disabled: saving,
      onPress: () => {
        if (typeof actions.dismiss === "function") actions.dismiss()
      },
    }),
  )
  body.push(ui.row({ key: "configure-dialog-actions", w: "full", gap: 8, justify: "end", pt: 4 }, footer))

  return ui.col({ key: "configure-plugin-dialog", w: "full", gap: 0, fill: "bg-base" }, [
    ui.dialogHeader({
      key: "configure-dialog-header",
      title: copy.configureDialogHeading(data.title || "Plugin"),
      closeLabel: copy.configureDialogClose,
    }),
    ui.col({ key: "configure-dialog-body", w: "full", px: 20, pt: 4, pb: 20, gap: 12 }, body),
  ])
}

module.exports = { render }
