"use strict"

const ui = require("@opencode/ui")
const copy = require("./copy")
const { createController } = require("./controller")
const installDialog = require("./install-dialog")
const configureDialog = require("./configure-dialog")
const browse = require("./browse")
const sources = require("./sources")

function noticeBanner(notice) {
  const danger = notice.tone === "danger"
  const success = notice.tone === "success"
  const fill = danger
    ? "status-danger-bg"
    : success
      ? "status-success-bg"
      : "status-info-bg"
  const titleColor = danger
    ? "status-danger-strong"
    : success
      ? "status-success"
      : "text-strong"
  const bodyColor = danger ? "status-danger-strong" : "text-base"
  const children = []
  if (typeof notice.title === "string" && notice.title !== "") {
    children.push(
      ui.text(notice.title, {
        key: "marketplace-notice-title",
        size: 13,
        weight: "semibold",
        lineHeight: 20,
        color: titleColor,
        wrap: true,
      }),
    )
  }
  if (typeof notice.text === "string" && notice.text !== "") {
    children.push(
      ui.text(notice.text, {
        key: "marketplace-notice-text",
        size: 12,
        lineHeight: 18,
        color: bodyColor,
        wrap: true,
        selectable: true,
      }),
    )
  }
  return ui.col(
    {
      key: "marketplace-notice",
      w: "full",
      gap: 4,
      px: 16,
      py: 12,
      radius: 8,
      border: "border-weak",
      borderWidth: 0.5,
      fill,
      role: danger ? "alert" : "status",
    },
    children,
  )
}

function errorBanner(message) {
  return ui.col(
    {
      key: "marketplace-error",
      w: "full",
      gap: 4,
      px: 16,
      py: 12,
      radius: 8,
      border: "border-weak",
      borderWidth: 0.5,
      fill: "status-danger-bg",
      role: "alert",
    },
    [
      ui.text(copy.loadErrorTitle, {
        key: "marketplace-error-title",
        size: 13,
        weight: "semibold",
        lineHeight: 20,
        color: "status-danger-strong",
        wrap: true,
      }),
      ui.text(message, {
        key: "marketplace-error-text",
        size: 12,
        lineHeight: 18,
        color: "status-danger-strong",
        wrap: true,
        selectable: true,
      }),
    ],
  )
}

function warningsBanner(warnings) {
  return ui.col(
    {
      key: "marketplace-warnings",
      w: "full",
      gap: 4,
      px: 16,
      py: 12,
      radius: 8,
      border: "border-weak",
      borderWidth: 0.5,
      fill: "status-warning-bg",
      role: "alert",
    },
    [
      ui.text(copy.warningTitle, {
        key: "marketplace-warnings-title",
        size: 13,
        weight: "semibold",
        lineHeight: 20,
        color: "status-warning",
        wrap: true,
      }),
      ...warnings.map((warning, index) =>
        ui.text(warning, {
          key: `marketplace-warning:${index}`,
          size: 12,
          lineHeight: 18,
          color: "status-warning",
          wrap: true,
          selectable: true,
        }),
      ),
    ],
  )
}

/**
 * Settings → Marketplace controller for the window half.
 *
 * @param {WindowContext} ctx
 * @param {{
 *   Server: ServerService,
 *   Servers: ServersService,
 *   Sessions: SessionsService,
 *   System: SystemService,
 *   Toast: ToastService,
 *   Dialog: DialogService,
 *   App?: AppService,
 * }} services
 */
function createSettingsPage(ctx, services) {
  const { Server, Servers, Sessions, System, Toast, Dialog, App } = services
  const changed = ctx.CreateSignal()
  const searchEditor = ctx.CreateEditor("")
  const sourceEditor = ctx.CreateEditor("")
  let generation = 0
  let started = false
  let loadScheduled = false
  let disposed = false

  const controller = createController({
    Server,
    Servers,
    Sessions,
    System,
    Toast,
    Dialog,
    searchEditor,
    sourceEditor,
    createEditor: (initial) => ctx.CreateEditor(initial),
    onChange: () => bump(),
  })
  const model = controller.model
  const actions = controller.actions

  if (ctx && typeof ctx.AddDialog === "function") {
    ctx.AddDialog({
      id: "install-plugin",
      title: copy.installDialogTitle,
      size: "normal",
      render: (_view, props) => installDialog.render(props, actions),
      onDismiss: () => {
        actions.dismissInstall()
      },
    })
    ctx.AddDialog({
      id: "configure-plugin",
      title: copy.configureDialogPageTitle,
      size: "normal",
      render: (view) =>
        view.Memo(
          "configure-plugin-dialog",
          `${changed.Version()}:${controller.configureVersion()}`,
          () => {
            const props = controller.configureDialogProps()
            return props ? configureDialog.render(view, props) : null
          },
        ),
      onDismiss: () => {
        actions.dismissConfigure()
      },
    })
  }

  function bump() {
    if (disposed) return
    generation += 1
    changed.Fire()
  }

  searchEditor.Changed.Connect(() => bump())
  sourceEditor.Changed.Connect(() => bump())

  function version() {
    return `${changed.Version()}:${generation}:${searchEditor.Version()}:${sourceEditor.Version()}`
  }

  function requestPageLoad() {
    if (disposed || loadScheduled) return
    loadScheduled = true
    task.delay(0, () => {
      loadScheduled = false
      if (!disposed) void controller.load()
    })
  }

  function onRouteChanged(routeArg) {
    if (disposed) return
    let route = routeArg
    try {
      if (App && typeof App.Route === "function") route = App.Route() ?? routeArg
    } catch {
      // Fall back to the signal payload.
    }
    if (
      route &&
      typeof route === "object" &&
      typeof route.kind === "string" &&
      route.kind !== "settings"
    ) {
      return
    }
    started = true
    requestPageLoad()
  }

  if (App) {
    try {
      if (App.RouteChanged && typeof App.RouteChanged.Connect === "function") {
        App.RouteChanged.Connect((route) => onRouteChanged(route))
      }
    } catch {
      // Older hosts without route events still load on first render.
    }
  }

  function startFromRender() {
    if (started) return
    started = true
    requestPageLoad()
  }

  function pageTabs() {
    const plugins = model.catalog && Array.isArray(model.catalog.plugins) ? model.catalog.plugins : null
    const sourcesList =
      model.catalog && Array.isArray(model.catalog.sources) ? model.catalog.sources : null
    return ui.tabs({
      key: "marketplace-tabs",
      w: "full",
      items: [
        {
          id: "browse",
          label: copy.tabBrowse,
          icon: "extensions",
          ...(plugins ? { badge: String(plugins.length) } : {}),
        },
        {
          id: "sources",
          label: copy.tabSources,
          icon: "globe",
          ...(sourcesList ? { badge: String(sourcesList.length) } : {}),
        },
      ],
      value: model.tab === "sources" ? "sources" : "browse",
      variant: "pill",
      onChange: (event) => {
        if (typeof event.value === "string") actions.setTab(event.value)
      },
    })
  }

  function render(hostView) {
    startFromRender()
    return hostView.Memo("marketplace-settings-page", version(), () => {
      const children = [pageTabs()]
      if (model.error) children.push(errorBanner(model.error))
      if (model.notice) children.push(noticeBanner(model.notice))
      const warnings =
        model.catalog && Array.isArray(model.catalog.warnings)
          ? model.catalog.warnings.filter(
              (warning) => typeof warning === "string" && warning.trim() !== "",
            )
          : []
      if (warnings.length > 0) children.push(warningsBanner(warnings))
      if (model.tab === "sources") children.push(sources.render(model, actions))
      else children.push(browse.render(model, actions))
      return ui.col({ key: "marketplace-settings", w: "full", gap: 16 }, children)
    })
  }

  function renderActions(hostView) {
    return hostView.Memo("marketplace-settings-actions", version(), () =>
      ui.button({
        key: "marketplace-refresh",
        text: copy.refresh,
        variant: "neutral",
        size: "small",
        icon: "refresh",
        loading: model.busy === "refresh",
        disabled: model.loading || model.busy !== undefined,
        onPress: () => {
          void actions.refreshAll()
        },
      }),
    )
  }

  ctx.Disposing.Connect(() => {
    disposed = true
    controller.dispose()
  })

  return {
    render,
    renderActions,
  }
}

module.exports = { createSettingsPage }
