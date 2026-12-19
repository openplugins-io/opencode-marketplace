"use strict"

const configuration = require("./configuration")
const { callServerRpc } = require("./rpc")
const guiState = require("./state")

const STATUS_RETRY_ATTEMPTS = 20
const STATUS_RETRY_DELAY_MS = 150

function pluginTitle(plugin) {
  if (typeof plugin.displayName === "string" && plugin.displayName.trim() !== "") {
    return plugin.displayName.trim()
  }
  return typeof plugin.name === "string" ? plugin.name : "Plugin"
}

function marketplaceLine(plugin) {
  const marketplace = plugin && plugin.marketplace
  if (!marketplace || typeof marketplace !== "object") return ""
  const name =
    typeof marketplace.name === "string" && marketplace.name.trim() !== ""
      ? marketplace.name.trim()
      : ""
  const display =
    typeof marketplace.displayName === "string" && marketplace.displayName.trim() !== ""
      ? marketplace.displayName.trim()
      : ""
  const label = display !== "" && name !== "" ? `${display} (${name})` : display || name
  const input =
    typeof marketplace.input === "string" && marketplace.input.trim() !== ""
      ? marketplace.input.trim()
      : ""
  return [label, input].filter((part) => part !== "").join(" · ")
}

function createConfigure(deps) {
  const {
    Server,
    Dialog,
    Toast,
    copy,
    wait,
    createEditor,
    onSnapshot,
    onSaved,
  } = deps
  const sleep =
    typeof wait === "function"
      ? wait
      : (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const editorFactory =
    typeof createEditor === "function"
      ? createEditor
      : () => {
          throw new Error("Editor factory is unavailable.")
        }
  let disposed = false
  let revision = 0
  let state = {
    open: false,
    plugin: null,
    fields: [],
    editors: new Map(),
    status: null,
    loading: false,
    saving: false,
    error: undefined,
    attempt: 0,
  }

  function clearEditors() {
    for (const editor of state.editors.values()) {
      try {
        editor.SetText("")
      } catch {
        // Editors may already be released by the host.
      }
    }
  }

  function snapshot() {
    if (!state.open || !state.plugin) return undefined
    return {
      pluginId: state.plugin.id,
      name: state.plugin.name,
      title: state.plugin.title,
      marketplaceLine: state.plugin.marketplaceLine,
      source: state.plugin.source,
      fields: state.fields.map((field) => ({ ...field })),
      status: state.status ? configuration.parseStatus(state.status) : null,
      loading: state.loading,
      saving: state.saving,
      error: state.error,
    }
  }

  function publish() {
    if (disposed) return
    revision += 1
    if (typeof onSnapshot === "function") onSnapshot(snapshot())
  }

  function isActive(attempt) {
    return !disposed && state.open && state.attempt === attempt
  }

  async function loadStatus(attempt) {
    let lastError
    for (let index = 0; index < STATUS_RETRY_ATTEMPTS; index += 1) {
      if (!isActive(attempt)) return
      try {
        const raw = await callServerRpc(Server, state.plugin.name, "status", {})
        if (!isActive(attempt)) return
        const status = configuration.parseStatus(raw)
        if (!status) {
          state.loading = false
          state.error = "Plugin returned an invalid configuration status."
          publish()
          return
        }
        state.status = status
        state.loading = false
        state.error = undefined
        for (const field of state.fields) {
          if (field.type !== "text") continue
          const editor = state.editors.get(field.name)
          if (!editor) continue
          const value = status.values[field.name]
          editor.SetText(typeof value === "string" ? value : "")
        }
        publish()
        return
      } catch (cause) {
        lastError = cause
        if (!isActive(attempt)) return
        if (index < STATUS_RETRY_ATTEMPTS - 1) await sleep(STATUS_RETRY_DELAY_MS)
      }
    }
    if (!isActive(attempt)) return
    state.loading = false
    state.error = guiState.errorMessage(lastError)
    publish()
  }

  function open(plugin) {
    if (disposed || !plugin || typeof plugin !== "object") return
    const fields = configuration.normalizeFields(plugin.configuration)
    if (fields.length === 0) return
    if (state.open) {
      clearEditors()
    }
    const attempt = state.attempt + 1
    const editors = new Map()
    for (const field of fields) editors.set(field.name, editorFactory(""))
    state = {
      open: true,
      plugin: {
        id: typeof plugin.id === "string" ? plugin.id : plugin.name,
        name: plugin.name,
        title: pluginTitle(plugin),
        marketplaceLine: marketplaceLine(plugin),
        source: typeof plugin.source === "string" ? plugin.source : "",
      },
      fields,
      editors,
      status: null,
      loading: true,
      saving: false,
      error: undefined,
      attempt,
    }
    try {
      if (Dialog && typeof Dialog.Open === "function") Dialog.Open("configure-plugin", {})
    } catch (cause) {
      state.loading = false
      state.error = guiState.errorMessage(cause)
      publish()
      return
    }
    publish()
    void loadStatus(attempt)
  }

  function retry() {
    if (disposed || !state.open || state.loading || state.saving) return
    const attempt = state.attempt + 1
    state.attempt = attempt
    state.loading = true
    state.error = undefined
    publish()
    void loadStatus(attempt)
  }

  async function save() {
    if (disposed || !state.open || state.loading || state.saving) return
    if (!state.status || !state.status.editable) return
    const attempt = state.attempt
    const plugin = state.plugin
    const fields = state.fields
    const draftValues = {}
    for (const field of fields) {
      const editor = state.editors.get(field.name)
      const value = editor ? editor.Text() : ""
      draftValues[field.name] = typeof value === "string" ? value : ""
    }
    const missing = configuration.missingRequired(fields, state.status, draftValues)
    if (missing) {
      state.error = missing
      publish()
      return
    }
    const values = configuration.buildValues(fields, state.status, draftValues)
    state.saving = true
    state.error = undefined
    publish()
    try {
      const raw = await callServerRpc(Server, plugin.name, "configure", { values })
      if (!isActive(attempt)) return
      const status = configuration.parseStatus(raw)
      if (!status) throw new Error("Plugin returned an invalid configuration status.")
      state.status = status
      state.saving = false
      state.loading = false
      state.open = false
      state.error = undefined
      clearEditors()
      state.editors = new Map()
      state.fields = []
      state.status = null
      try {
        if (Dialog && typeof Dialog.Close === "function") Dialog.Close()
      } catch {
        // Host may already have closed the dialog.
      }
      try {
        if (Toast && typeof Toast.Success === "function") {
          Toast.Success(copy.configuredTitle, plugin.title)
        }
      } catch {
        // Toasts are best-effort; the page notice carries the result.
      }
      if (typeof onSaved === "function") onSaved(plugin)
      publish()
    } catch (cause) {
      if (!isActive(attempt)) return
      state.saving = false
      state.error = guiState.errorMessage(cause)
      publish()
    }
  }

  function finishClose(closeDialog) {
    if (disposed || !state.open) return
    state.attempt += 1
    state.open = false
    state.loading = false
    state.saving = false
    state.error = undefined
    state.status = null
    state.fields = []
    clearEditors()
    state.editors = new Map()
    if (closeDialog) {
      try {
        if (Dialog && typeof Dialog.Close === "function") Dialog.Close()
      } catch {
        // Host may already have closed the dialog.
      }
    }
    publish()
  }

  function close() {
    if (disposed || !state.open || state.saving) return
    finishClose(true)
  }

  function dismiss() {
    if (disposed || !state.open) return
    finishClose(false)
  }

  function dispose() {
    disposed = true
    state.attempt += 1
    state.open = false
    clearEditors()
    state.editors = new Map()
  }

  function dialogProps() {
    if (!state.open || !state.plugin) return null
    const editors = {}
    for (const [name, editor] of state.editors.entries()) editors[name] = editor
    return {
      title: state.plugin.title,
      marketplaceLine: state.plugin.marketplaceLine,
      source: state.plugin.source,
      fields: state.fields,
      editors,
      status: state.status,
      loading: state.loading,
      saving: state.saving,
      error: state.error,
      actions: {
        save: () => void save(),
        dismiss: close,
        retry,
      },
    }
  }

  return {
    open,
    retry,
    save,
    close,
    dismiss,
    dispose,
    dialogProps,
    state: snapshot,
    version: () => revision,
  }
}

module.exports = { createConfigure }
