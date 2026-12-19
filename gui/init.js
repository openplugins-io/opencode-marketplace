"use strict"

const plugin = require("@opencode/plugin")
const copy = require("./copy")
const { createSettingsPage } = require("./settings-page")

module.exports = plugin.defineWindow((ctx) => {
  const Server = ctx.GetService("Server")
  const Servers = ctx.GetService("Servers")
  const Sessions = ctx.GetService("Sessions")
  const Layout = ctx.GetService("Layout")
  const Dialog = ctx.GetService("Dialog")
  const Toast = ctx.GetService("Toast")
  const System = ctx.GetService("System")
  const App = ctx.GetService("App")

  const page = createSettingsPage(ctx, {
    Server,
    Servers,
    Sessions,
    System,
    Toast,
    Dialog,
    App,
  })

  ctx.AddSettingsPage({
    id: "marketplace",
    title: copy.pageTitle,
    description: copy.pageDescription,
    icon: "status",
    entries: [
      {
        id: "marketplace-browse",
        title: copy.entryBrowseTitle,
        description: copy.entryBrowseDescription,
        keywords: "marketplace plugins browse search install update uninstall",
      },
      {
        id: "marketplace-sources",
        title: copy.entrySourcesTitle,
        description: copy.entrySourcesDescription,
        keywords: "marketplace sources add refresh remove",
      },
    ],
    render: (view) => page.render(view),
    renderActions: (view) => page.renderActions(view),
  })

  ctx.AddCommand({
    id: "open",
    title: copy.commandOpen,
    description: copy.commandDescription,
    keywords: "marketplace plugins sources install",
    slash: { name: "marketplace" },
    run: () => {
      Layout.OpenSettings("marketplace")
    },
  })
})
