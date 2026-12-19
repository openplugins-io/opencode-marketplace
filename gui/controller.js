"use strict"

const state = require("./state")
const rpc = require("./rpc")
const config = require("./config")
const configuration = require("./configuration")
const copy = require("./copy")
const { createConfigure } = require("./configure")

const REFRESH_MAX_AGE_MS = 5 * 60 * 1000
const SETTLE_STATE_ATTEMPTS = 20
const SETTLE_STATE_INTERVAL_MS = 150
const CLEAR_SETTINGS_ATTEMPTS = 20
const CLEAR_SETTINGS_INTERVAL_MS = 150
const CLEAR_SETTINGS_DEADLINE_MS = 3000
const CLEAR_SETTINGS_RPC_TIMEOUT_SECONDS = 2

function createController(deps) {
  const {
    Server,
    Servers,
    Sessions,
    System,
    Toast,
    Dialog,
    searchEditor,
    sourceEditor,
    createEditor,
    onChange,
    wait: waitDependency,
    now = () => Date.now(),
  } = deps
  const notify = typeof onChange === "function" ? onChange : () => {}
  const wait =
    typeof waitDependency === "function"
      ? waitDependency
      : (ms) => new Promise((resolve) => setTimeout(resolve, ms))

  let disposed = false
  let opSeq = 0
  let modalOpen = false
  let pendingInstall
  let lastInstalledSpecs = []

  const model = {
    tab: "browse",
    catalog: undefined,
    loading: false,
    busy: undefined,
    error: undefined,
    notice: undefined,
    addError: undefined,
    selectedId: undefined,
    marketplaceFilter: "all",
    configure: undefined,
    searchEditor,
    sourceEditor,
  }

  const configure = createConfigure({
    Server,
    Dialog,
    Toast,
    copy,
    wait,
    createEditor,
    onSnapshot: (snapshot) => {
      model.configure = snapshot
      notifyChange()
    },
    onSaved: (plugin) => {
      model.notice = {
        tone: "success",
        title: `${copy.configuredTitle}: ${plugin.title}`,
        text: copy.configuredText,
        pluginId: plugin.id,
      }
    },
  })

  function notifyChange() {
    if (!disposed) notify()
  }

  function toastSuccess(title, description) {
    try {
      if (Toast && typeof Toast.Success === "function") Toast.Success(title, description)
    } catch {
      // Toasts are best-effort; the inline page state still carries the result.
    }
  }

  function toastError(title, description) {
    try {
      if (Toast && typeof Toast.Error === "function") Toast.Error(title, description)
    } catch {
      // Toasts are best-effort; the inline page state still carries the error.
    }
  }

  function currentServerKey() {
    const routed = Sessions && typeof Sessions.Routed === "function" ? Sessions.Routed() : null
    if (routed && typeof routed.serverId === "string" && routed.serverId !== "") {
      return routed.serverId
    }
    const current = Servers && typeof Servers.Current === "function" ? Servers.Current() : null
    return typeof current === "string" && current !== "" ? current : "local"
  }

  function configErrorDetail(response) {
    if (!response || typeof response !== "object") return "request failed"
    if (typeof response.error === "string" && response.error.trim() !== "") {
      return response.error.trim()
    }
    const json = response.json
    if (json && typeof json === "object") {
      if (typeof json.message === "string" && json.message.trim() !== "") {
        return json.message.trim()
      }
      if (
        json.error &&
        typeof json.error === "object" &&
        typeof json.error.message === "string" &&
        json.error.message.trim() !== ""
      ) {
        return json.error.message.trim()
      }
      if (typeof json.error === "string" && json.error.trim() !== "") {
        return json.error.trim()
      }
    }
    if (typeof response.text === "string" && response.text.trim() !== "") {
      return response.text.trim()
    }
    if (typeof response.status === "number") return `HTTP ${response.status}`
    return "request failed"
  }

  async function readInstalledSpecs() {
    let response
    try {
      response = await Server.RequestAsync("GET", "/api/config", null, {
        server: currentServerKey(),
      })
    } catch (cause) {
      throw new Error(
        `Could not read installed plugins from OpenCode: ${state.errorMessage(cause)}`,
      )
    }
    if (!response || response.ok !== true) {
      throw new Error(
        `Could not read installed plugins from OpenCode: ${configErrorDetail(response)}`,
      )
    }
    const specs = config.extractInstalledSpecs(response)
    lastInstalledSpecs = specs
    return specs
  }

  function normalizeCatalog(value) {
    if (!value || typeof value !== "object") {
      return { plugins: [], sources: [], warnings: [] }
    }
    return {
      plugins: Array.isArray(value.plugins)
        ? value.plugins.filter(
            (plugin) => plugin && typeof plugin === "object" && typeof plugin.id === "string",
          )
        : [],
      sources: Array.isArray(value.sources)
        ? value.sources.filter(
            (source) => source && typeof source === "object" && typeof source.id === "string",
          )
        : [],
      warnings: Array.isArray(value.warnings)
        ? value.warnings.filter((warning) => typeof warning === "string")
        : [],
    }
  }

  function isCurrent(seq) {
    return !disposed && seq === opSeq
  }

  function beginBusy(key, clearNotice = true) {
    if (disposed || model.loading || model.busy !== undefined || modalOpen) return null
    const seq = ++opSeq
    model.busy = key
    if (clearNotice) model.notice = undefined
    notifyChange()
    return seq
  }

  function finishBusy(seq) {
    if (seq === opSeq && !disposed) {
      model.busy = undefined
      notifyChange()
    }
  }

  async function confirmDialog(options) {
    modalOpen = true
    try {
      const confirmed = await Dialog.ConfirmAsync(options)
      return { confirmed: confirmed === true }
    } catch (cause) {
      return { confirmed: false, error: state.errorMessage(cause) }
    } finally {
      modalOpen = false
    }
  }

  function finishInstallDialog(confirmed, closeDialog = true) {
    const pending = pendingInstall
    if (!pending) return false
    pendingInstall = undefined
    modalOpen = false
    if (closeDialog) {
      try {
        if (Dialog && typeof Dialog.Close === "function") Dialog.Close()
      } catch {
        // The host may already have closed the dialog while dismissing it.
      }
    }
    pending.resolve({ confirmed })
    return true
  }

  function confirmInstall() {
    return finishInstallDialog(true)
  }

  function cancelInstall() {
    return finishInstallDialog(false)
  }

  function dismissInstall() {
    return finishInstallDialog(false, false)
  }

  async function confirmInstallDialog(data) {
    modalOpen = true
    return new Promise((resolve) => {
      pendingInstall = { resolve }
      try {
        if (!Dialog || typeof Dialog.Open !== "function") {
          throw new Error("Dialog service is unavailable.")
        }
        Dialog.Open("install-plugin", data)
      } catch (cause) {
        pendingInstall = undefined
        modalOpen = false
        resolve({ confirmed: false, error: state.errorMessage(cause) })
      }
    })
  }

  async function reloadList(seq) {
    const installed = await readInstalledSpecs()
    if (!isCurrent(seq)) return null
    const catalog = normalizeCatalog(await rpc.callRpc(Server, "list", { installed }))
    if (!isCurrent(seq)) return null
    model.catalog = catalog
    if (model.selectedId && !catalog.plugins.some((plugin) => plugin.id === model.selectedId)) {
      model.selectedId = undefined
    }
    return catalog
  }

  function installedStateMatches(catalog, pluginId, expectedInstalled) {
    const current = catalog.plugins.find((plugin) => plugin.id === pluginId)
    if (expectedInstalled) return Boolean(current && current.installed === true)
    return !current || current.installed !== true
  }

  async function settleCatalogState(seq, plugin, expectedInstalled) {
    let catalog = await reloadList(seq)
    if (!isCurrent(seq) || !catalog) return { catalog, settled: false }
    if (expectedInstalled === undefined) return { catalog, settled: true }
    if (installedStateMatches(catalog, plugin.id, expectedInstalled)) {
      return { catalog, settled: true }
    }
    for (let attempt = 1; attempt < SETTLE_STATE_ATTEMPTS; attempt += 1) {
      await wait(SETTLE_STATE_INTERVAL_MS)
      if (!isCurrent(seq)) return { catalog: null, settled: false }
      catalog = await reloadList(seq)
      if (!isCurrent(seq) || !catalog) return { catalog, settled: false }
      if (installedStateMatches(catalog, plugin.id, expectedInstalled)) {
        return { catalog, settled: true }
      }
    }
    return { catalog, settled: false }
  }

  async function load() {
    if (disposed || model.loading || model.busy !== undefined || modalOpen) return
    const seq = ++opSeq
    model.loading = true
    model.error = undefined
    model.notice = undefined
    notifyChange()
    let shouldRefresh = false
    try {
      const installed = await readInstalledSpecs()
      if (!isCurrent(seq)) return
      const catalog = normalizeCatalog(await rpc.callRpc(Server, "list", { installed }))
      if (!isCurrent(seq)) return
      model.catalog = catalog
      shouldRefresh = state.needsRefresh(catalog, now(), REFRESH_MAX_AGE_MS)
    } catch (cause) {
      if (!isCurrent(seq)) return
      model.error = state.errorMessage(cause)
    } finally {
      if (isCurrent(seq)) {
        model.loading = false
        notifyChange()
      }
    }
    if (shouldRefresh && isCurrent(seq) && !disposed) {
      await refreshAll({ auto: true })
    }
  }

  async function refreshAll(options = {}) {
    const auto = Boolean(options && options.auto)
    const seq = beginBusy("refresh", !auto)
    if (seq === null) return
    try {
      const installed = await readInstalledSpecs()
      if (!isCurrent(seq)) return
      const catalog = normalizeCatalog(
        await rpc.callRpc(Server, "refresh", { sourceId: null, installed }),
      )
      if (!isCurrent(seq)) return
      model.catalog = catalog
      model.error = undefined
      if (model.selectedId && !catalog.plugins.some((plugin) => plugin.id === model.selectedId)) {
        model.selectedId = undefined
      }
      if (!auto) {
        const failed = catalog.sources.filter(
          (source) => typeof source.error === "string" && source.error.trim() !== "",
        ).length
        if (failed > 0) {
          toastError(copy.refreshFinishedWithErrors, copy.refreshFinishedWithErrorsDescription)
        } else {
          toastSuccess(copy.refreshedTitle)
        }
      }
    } catch (cause) {
      if (!isCurrent(seq)) return
      const message = state.errorMessage(cause)
      model.notice = { tone: "danger", title: copy.refreshFailedTitle, text: message }
      if (!auto) toastError(copy.refreshFailedTitle, message)
    } finally {
      finishBusy(seq)
    }
  }

  async function refreshSource(source) {
    const sourceId = typeof source === "string" ? source : source && source.id
    if (typeof sourceId !== "string" || sourceId === "") return
    const seq = beginBusy(`refresh:${sourceId}`)
    if (seq === null) return
    try {
      const installed = await readInstalledSpecs()
      if (!isCurrent(seq)) return
      const catalog = normalizeCatalog(
        await rpc.callRpc(Server, "refresh", { sourceId, installed }),
      )
      if (!isCurrent(seq)) return
      model.catalog = catalog
      model.error = undefined
      if (model.selectedId && !catalog.plugins.some((plugin) => plugin.id === model.selectedId)) {
        model.selectedId = undefined
      }
      const updated = catalog.sources.find((item) => item.id === sourceId)
      if (updated && typeof updated.error === "string" && updated.error.trim() !== "") {
        toastError(copy.refreshSourceFailedTitle, updated.error)
      } else {
        toastSuccess(copy.refreshSourceSuccessTitle, updated ? updated.displayName : sourceId)
      }
    } catch (cause) {
      if (!isCurrent(seq)) return
      const message = state.errorMessage(cause)
      model.notice = { tone: "danger", title: copy.refreshSourceFailedTitle, text: message }
      toastError(copy.refreshSourceFailedTitle, message)
    } finally {
      finishBusy(seq)
    }
  }

  async function addSource() {
    if (disposed || modalOpen) return
    const source = sourceEditor ? sourceEditor.Text().trim() : ""
    if (source === "") {
      model.addError = copy.sourceRequired
      notifyChange()
      return
    }
    if (model.loading || model.busy !== undefined || modalOpen) return
    model.addError = undefined
    const seq = beginBusy("add")
    if (seq === null) return
    try {
      const installed = await readInstalledSpecs()
      if (!isCurrent(seq)) return
      const catalog = normalizeCatalog(
        await rpc.callRpc(Server, "add", { source, installed }),
      )
      if (!isCurrent(seq)) return
      model.catalog = catalog
      if (sourceEditor) sourceEditor.SetText("")
      toastSuccess(copy.addedTitle, source)
    } catch (cause) {
      if (!isCurrent(seq)) return
      const message = state.errorMessage(cause)
      model.addError = message
      toastError(copy.addFailedTitle, message)
    } finally {
      finishBusy(seq)
    }
  }

  async function removeSource(source) {
    const sourceId = typeof source === "string" ? source : source && source.id
    if (typeof sourceId !== "string" || sourceId === "") return
    if (disposed || model.loading || model.busy !== undefined || modalOpen) return
    const inputText = source && typeof source.input === "string" ? source.input : sourceId
    const title =
      (source && (source.displayName || source.input)) || sourceId
    const confirmation = await confirmDialog({
      title: `Remove ${title}?`,
      body: `${copy.removeSourceBody}\n\n${inputText}`,
      confirmLabel: copy.removeSourceConfirm,
      cancelLabel: copy.cancel,
      destructive: true,
    })
    if (confirmation.error) {
      model.notice = {
        tone: "danger",
        title: copy.removeFailedTitle,
        text: confirmation.error,
      }
      toastError(copy.removeFailedTitle, confirmation.error)
      notifyChange()
      return
    }
    if (!confirmation.confirmed || disposed) return
    const seq = beginBusy(`remove:${sourceId}`)
    if (seq === null) return
    try {
      const installed = await readInstalledSpecs()
      if (!isCurrent(seq)) return
      const catalog = normalizeCatalog(
        await rpc.callRpc(Server, "remove", { sourceId, installed }),
      )
      if (!isCurrent(seq)) return
      model.catalog = catalog
      if (model.selectedId && !catalog.plugins.some((plugin) => plugin.id === model.selectedId)) {
        model.selectedId = undefined
      }
      toastSuccess(copy.removedTitle, title)
    } catch (cause) {
      if (!isCurrent(seq)) return
      const message = state.errorMessage(cause)
      model.notice = { tone: "danger", title: copy.removeFailedTitle, text: message }
      toastError(copy.removeFailedTitle, message)
    } finally {
      finishBusy(seq)
    }
  }

  function marketplaceLabel(plugin) {
    const marketplace = plugin.marketplace
    if (!marketplace || typeof marketplace !== "object") return ""
    if (typeof marketplace.displayName === "string" && marketplace.displayName.trim() !== "") {
      return `${marketplace.displayName} (${marketplace.name})`
    }
    return marketplace.name
  }

  async function clearPluginSettings(plugin, isCurrent) {
    const startedAt = now()
    let lastError
    for (let attempt = 0; attempt < CLEAR_SETTINGS_ATTEMPTS; attempt += 1) {
      if (!isCurrent()) return undefined
      try {
        await rpc.callServerRpc(Server, plugin.name, "clear", {}, {
          timeout: CLEAR_SETTINGS_RPC_TIMEOUT_SECONDS,
        })
        return undefined
      } catch (cause) {
        lastError = cause
      }
      if (attempt + 1 >= CLEAR_SETTINGS_ATTEMPTS) break
      if (now() - startedAt >= CLEAR_SETTINGS_DEADLINE_MS) break
      try {
        await wait(CLEAR_SETTINGS_INTERVAL_MS)
      } catch (cause) {
        lastError = cause
        break
      }
    }
    return copy.uninstallClearFailed(state.errorMessage(lastError))
  }

  async function runPluginCommand(kind, plugin, input, title, options = {}) {
    const actionKey = `${kind}:${plugin.id || plugin.name}`
    let warning =
      options && typeof options.warning === "string" && options.warning.trim() !== ""
        ? options.warning.trim()
        : ""
    const withWarning = (text) => (warning === "" ? text : `${text}\n\n${warning}`)
    const labels =
      kind === "install"
        ? {
            successNotice: `${copy.installedTitle}: ${title}`,
            failureNotice: `${copy.installFailedTitle}: ${title}`,
            toastSuccess: copy.installedTitle,
            toastFailure: copy.installFailedTitle,
          }
        : kind === "uninstall"
          ? {
              successNotice: `${copy.uninstalledTitle}: ${title}`,
              failureNotice: `${copy.uninstallFailedTitle}: ${title}`,
              toastSuccess: copy.uninstalledTitle,
              toastFailure: copy.uninstallFailedTitle,
            }
          : {
              successNotice: `${copy.updatedTitle}: ${title}`,
              failureNotice: `${copy.updateFailedTitle}: ${title}`,
              toastSuccess: copy.updatedTitle,
              toastFailure: copy.updateFailedTitle,
            }
    const seq = beginBusy(actionKey)
    if (seq === null) return false
    let succeeded = false
    try {
      if (typeof options.before === "function") {
        const beforeWarning = await options.before(seq)
        if (!isCurrent(seq)) return false
        if (typeof beforeWarning === "string" && beforeWarning.trim() !== "") {
          const trimmed = beforeWarning.trim()
          warning = warning === "" ? trimmed : `${warning}\n\n${trimmed}`
        }
      }
      const result = await rpc.callRpc(Server, kind, input)
      if (!isCurrent(seq)) return false
      succeeded = Boolean(result && result.ok === true)
      const output = copy.formatCommandOutput(result)
      model.notice = {
        tone: succeeded ? "success" : "danger",
        title: succeeded ? labels.successNotice : labels.failureNotice,
        text: withWarning(output),
        pluginId: plugin.id,
      }
      if (succeeded) toastSuccess(labels.toastSuccess, title)
      else toastError(labels.toastFailure, output)

      const expectedInstalled = succeeded
        ? kind === "uninstall"
          ? false
          : true
        : undefined
      try {
        const settled = await settleCatalogState(seq, plugin, expectedInstalled)
        if (expectedInstalled !== undefined && !settled.settled) {
          model.notice = {
            tone: model.notice ? model.notice.tone : "info",
            title: model.notice ? model.notice.title : labels.successNotice,
            text: `${model.notice ? model.notice.text : output}\n\nInstalled state is still updating. Refresh to check again.`,
            pluginId: plugin.id,
          }
        }
      } catch (refreshCause) {
        if (!isCurrent(seq)) return false
        const refreshMessage = state.errorMessage(refreshCause)
        model.notice = {
          tone: "danger",
          title: model.notice ? model.notice.title : labels.failureNotice,
          text: `${model.notice ? model.notice.text : output}\n\nCould not refresh installed plugins: ${refreshMessage}`,
          pluginId: plugin.id,
        }
        toastError(copy.refreshFailedTitle, refreshMessage)
      }
    } catch (cause) {
      if (!isCurrent(seq)) return false
      const message = state.errorMessage(cause)
      model.notice = {
        tone: "danger",
        title: labels.failureNotice,
        text: message,
        pluginId: plugin.id,
      }
      toastError(labels.toastFailure, message)
    } finally {
      finishBusy(seq)
    }
    return succeeded && isCurrent(seq)
  }

  async function install(plugin) {
    if (!plugin || typeof plugin !== "object" || plugin.manual || plugin.installed) return
    if (typeof plugin.source !== "string" || plugin.source.trim() === "") return
    if (
      !plugin.marketplace ||
      typeof plugin.marketplace.name !== "string" ||
      typeof plugin.name !== "string"
    ) {
      return
    }
    if (disposed || model.loading || model.busy !== undefined || modalOpen) return
    const title = state.pluginSubtitle(plugin) || plugin.name
    const confirmation = await confirmInstallDialog({
      title,
      name: plugin.name,
      description: typeof plugin.description === "string" ? plugin.description : "",
      version: typeof plugin.version === "string" ? plugin.version : "",
      source: plugin.source,
      marketplace: marketplaceLabel(plugin),
      marketplaceInput:
        plugin.marketplace && typeof plugin.marketplace.input === "string"
          ? plugin.marketplace.input
          : "",
      capabilities: Array.isArray(plugin.capabilities)
        ? plugin.capabilities.filter(
            (capability) => typeof capability === "string" && capability.trim() !== "",
          )
        : [],
    })
    if (confirmation.error) {
      model.notice = {
        tone: "danger",
        title: copy.confirmFailedTitle,
        text: confirmation.error,
      }
      toastError(copy.confirmFailedTitle, confirmation.error)
      notifyChange()
      return
    }
    if (!confirmation.confirmed || disposed) return
    const installed = await runPluginCommand(
      "install",
      plugin,
      { marketplace: plugin.marketplace.name, name: plugin.name },
      title,
    )
    if (installed && !disposed) configure.open(plugin)
  }

  async function uninstall(plugin) {
    if (!plugin || typeof plugin !== "object" || plugin.manual || !plugin.installed) return
    if (
      !plugin.marketplace ||
      typeof plugin.marketplace.name !== "string" ||
      typeof plugin.name !== "string"
    ) {
      return
    }
    if (disposed || model.loading || model.busy !== undefined || modalOpen) return
    const title = state.pluginSubtitle(plugin) || plugin.name
    const installedSpec = state.matchingInstalledSpec(plugin, lastInstalledSpecs)
    if (typeof installedSpec !== "string" || installedSpec === "") {
      model.notice = {
        tone: "danger",
        title: `${copy.uninstallFailedTitle}: ${title}`,
        text: copy.uninstallSpecMissing,
        pluginId: plugin.id,
      }
      notifyChange()
      return
    }
    const configured = configuration.normalizeFields(plugin.configuration).length > 0
    const confirmation = await confirmDialog({
      title: `Uninstall ${title}?`,
      body: `Plugin: ${title} (${plugin.name})\nMarketplace: ${marketplaceLabel(
        plugin,
      )}\nInstalled spec: ${installedSpec}\n\n${copy.uninstallWarning}${
        configured ? `\n\n${copy.uninstallClearsSettingsWarning}` : ""
      }`,
      confirmLabel: copy.uninstallConfirm,
      cancelLabel: copy.cancel,
      destructive: true,
    })
    if (confirmation.error) {
      model.notice = {
        tone: "danger",
        title: copy.uninstallFailedTitle,
        text: confirmation.error,
      }
      toastError(copy.uninstallFailedTitle, confirmation.error)
      notifyChange()
      return
    }
    if (!confirmation.confirmed || disposed) return
    await runPluginCommand(
      "uninstall",
      plugin,
      {
        marketplace: plugin.marketplace.name,
        name: plugin.name,
        installedSpec,
      },
      title,
      configured
        ? {
            before: async (commandSeq) => {
              try {
                return await clearPluginSettings(plugin, () => isCurrent(commandSeq))
              } catch (cause) {
                return copy.uninstallClearFailed(state.errorMessage(cause))
              }
            },
          }
        : {},
    )
  }

  async function update(plugin) {
    if (!plugin || typeof plugin !== "object" || plugin.manual || !plugin.installed) return
    if (
      !plugin.marketplace ||
      typeof plugin.marketplace.name !== "string" ||
      typeof plugin.name !== "string"
    ) {
      return
    }
    if (disposed || model.loading || model.busy !== undefined || modalOpen) return
    const title = state.pluginSubtitle(plugin) || plugin.name
    const installedSpec = state.matchingInstalledSpec(plugin, lastInstalledSpecs)
    if (typeof installedSpec !== "string" || installedSpec === "") {
      model.notice = {
        tone: "danger",
        title: `${copy.updateFailedTitle}: ${title}`,
        text: copy.updateSpecMissing,
        pluginId: plugin.id,
      }
      notifyChange()
      return
    }
    await runPluginCommand(
      "update",
      plugin,
      { marketplace: plugin.marketplace.name, name: plugin.name, installedSpec },
      title,
    )
  }

  function openManual(plugin) {
    const url = state.safeHttpUrl(plugin && plugin.manualInstallUrl)
    if (!url) {
      model.notice = {
        tone: "danger",
        title: copy.manualOpenFailedTitle,
        text: copy.invalidManualLink,
      }
      notifyChange()
      return
    }
    try {
      System.OpenExternal(url)
      model.notice = undefined
      notifyChange()
    } catch (cause) {
      const message = state.errorMessage(cause)
      model.notice = { tone: "danger", title: copy.manualOpenFailedTitle, text: message }
      toastError(copy.manualOpenFailedTitle, message)
      notifyChange()
    }
  }

  function openLink(url) {
    const safe = state.safeHttpUrl(url)
    if (!safe) {
      model.notice = {
        tone: "danger",
        title: copy.openLinkFailedTitle,
        text: copy.invalidLink,
      }
      notifyChange()
      return
    }
    try {
      System.OpenExternal(safe)
      model.notice = undefined
      notifyChange()
    } catch (cause) {
      const message = state.errorMessage(cause)
      model.notice = { tone: "danger", title: copy.openLinkFailedTitle, text: message }
      toastError(copy.openLinkFailedTitle, message)
      notifyChange()
    }
  }

  function setTab(tab) {
    if (tab !== "browse" && tab !== "sources") return
    if (model.tab === tab) return
    model.tab = tab
    notifyChange()
  }

  function selectPlugin(id) {
    if (typeof id !== "string" || id === "") return
    if (model.selectedId === id && model.tab === "browse") return
    model.selectedId = id
    model.tab = "browse"
    notifyChange()
  }

  function clearSelection() {
    if (model.selectedId === undefined) return
    model.selectedId = undefined
    notifyChange()
  }

  function setMarketplaceFilter(value) {
    const next = typeof value === "string" && value.trim() !== "" ? value : "all"
    if (model.marketplaceFilter === next) return
    model.marketplaceFilter = next
    notifyChange()
  }

  function clearFilters() {
    if (searchEditor && searchEditor.Text() !== "") searchEditor.SetText("")
    model.marketplaceFilter = "all"
    notifyChange()
  }

  function showSources() {
    setTab("sources")
  }

  function dispose() {
    disposed = true
    opSeq += 1
    modalOpen = false
    configure.dispose()
    const pending = pendingInstall
    pendingInstall = undefined
    if (pending) pending.resolve({ confirmed: false })
    model.loading = false
    model.busy = undefined
  }

  const actions = {
    reload: load,
    setTab,
    selectPlugin,
    clearSelection,
    setMarketplaceFilter,
    clearFilters,
    showSources,
    refreshAll,
    refreshSource,
    addSource,
    removeSource,
    install,
    confirmInstall,
    cancelInstall,
    dismissInstall,
    uninstall,
    update,
    openManual,
    openLink,
    configure: (plugin) => configure.open(plugin),
    retryConfigure: () => configure.retry(),
    saveConfigure: () => configure.save(),
    dismissConfigure: () => configure.dismiss(),
    closeConfigure: () => configure.close(),
  }

  return {
    model,
    actions,
    load,
    dispose,
    configureDialogProps: () => configure.dialogProps(),
    configureVersion: () => configure.version(),
  }
}

module.exports = { createController }
