"use strict"

const ui = require("@opencode/ui")
const state = require("./state")
const configuration = require("./configuration")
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

const HEADING = Object.freeze({
  size: 20,
  weight: "semibold",
  lineHeight: 28,
  color: "text-strong",
  wrap: true,
})

function marketplaceOptions(plugins) {
  const entries = new Map()
  for (const plugin of Array.isArray(plugins) ? plugins : []) {
    const marketplace = plugin && plugin.marketplace
    if (!marketplace || typeof marketplace.name !== "string" || marketplace.name === "") continue
    if (entries.has(marketplace.name)) continue
    const label =
      typeof marketplace.displayName === "string" && marketplace.displayName.trim() !== ""
        ? marketplace.displayName.trim()
        : marketplace.name
    entries.set(marketplace.name, label)
  }
  const options = Array.from(entries, ([value, label]) => ({ value, label }))
  options.sort((left, right) => left.label.localeCompare(right.label))
  return [{ value: "all", label: copy.allMarketplaces }, ...options]
}

function badges(plugin) {
  const nodes = []
  if (plugin.installed) {
    nodes.push(
      ui.badge({
        key: `plugin-installed:${plugin.id}`,
        text: copy.installed,
        variant: "success",
      }),
    )
  }
  if (plugin.manual) {
    nodes.push(
      ui.badge({
        key: `plugin-manual:${plugin.id}`,
        text: copy.manualBadge,
        variant: "subtle",
      }),
    )
  }
  if (typeof plugin.version === "string" && plugin.version.trim() !== "") {
    nodes.push(
      ui.badge({
        key: `plugin-version:${plugin.id}`,
        text: plugin.version.trim(),
        variant: "neutral",
        mono: true,
      }),
    )
  }
  return nodes
}

function pluginTitle(plugin) {
  const title = state.pluginSubtitle(plugin)
  return title !== "" ? title : plugin && typeof plugin.name === "string" ? plugin.name : ""
}

function pluginDescription(plugin) {
  return typeof plugin.description === "string" && plugin.description.trim() !== ""
    ? plugin.description.trim()
    : copy.noDescription
}

function marketplaceLabel(plugin) {
  const marketplace = plugin && plugin.marketplace
  if (!marketplace || typeof marketplace !== "object") return ""
  if (typeof marketplace.displayName === "string" && marketplace.displayName.trim() !== "") {
    return marketplace.displayName.trim()
  }
  return typeof marketplace.name === "string" ? marketplace.name : ""
}

function pluginCard(plugin, actions) {
  const title = pluginTitle(plugin)
  const label = marketplaceLabel(plugin)
  const tags = Array.isArray(plugin.tags)
    ? plugin.tags.filter((tag) => typeof tag === "string" && tag.trim() !== "").slice(0, 4)
    : []
  const meta = []
  if (label !== "") {
    meta.push(
      ui.badge({
        key: `plugin-market:${plugin.id}`,
        text: label,
        variant: "accent",
      }),
    )
  }
  tags.forEach((tag, index) => {
    meta.push(
      ui.badge({
        key: `plugin-tag:${plugin.id}:${index}`,
        text: `#${tag.trim()}`,
        variant: "subtle",
      }),
    )
  })

  return ui.col(
    {
      key: `plugin-card:${plugin.id}`,
      w: "full",
      gap: 6,
      px: 14,
      py: 12,
      fill: "surface-1",
      border: "border-weak",
      borderWidth: 0.5,
      radius: 8,
      hover: "surface-hover",
      press: "surface-press",
      cursor: "pointer",
      focusable: true,
      role: "button",
      label: `Open details for ${title}`,
      onPress: () => actions.selectPlugin(plugin.id),
    },
    [
      ui.row(
        { key: `plugin-card-header:${plugin.id}`, w: "full", gap: 8, align: "center", wrap: true },
        [
          ui.text(title, {
            key: `plugin-card-title:${plugin.id}`,
            ...TITLE,
            grow: 1,
            minW: 0,
          }),
          ...badges(plugin),
        ],
      ),
      ui.text(plugin.name, {
        key: `plugin-card-name:${plugin.id}`,
        ...MUTED,
        mono: true,
      }),
      ui.text(pluginDescription(plugin), {
        key: `plugin-card-description:${plugin.id}`,
        ...BODY,
        maxLines: 2,
      }),
      ...(meta.length > 0
        ? [
            ui.row(
              { key: `plugin-card-meta:${plugin.id}`, w: "full", gap: 6, align: "center", wrap: true },
              meta,
            ),
          ]
        : []),
    ],
  )
}

function loadingRow() {
  return ui.row(
    { key: "marketplace-browse-loading", w: "full", gap: 8, align: "center", px: 4, py: 12 },
    [
      ui.loader({ key: "marketplace-browse-loader", size: 16 }),
      ui.text(copy.loading, { key: "marketplace-browse-loading-text", ...MUTED }),
    ],
  )
}

function refreshRow() {
  return ui.row(
    { key: "marketplace-browse-refreshing", w: "full", gap: 8, align: "center", px: 4, py: 4 },
    [
      ui.loader({ key: "marketplace-browse-refreshing-loader", size: 14 }),
      ui.text(copy.refreshing, { key: "marketplace-browse-refreshing-text", ...MUTED }),
    ],
  )
}

function emptyState(key, title, description, action) {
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
  if (action) children.push(action)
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

function detailRow(id, title, description) {
  if (typeof description !== "string" || description.trim() === "") return null
  return ui.settingsRow({
    key: `plugin-detail-row:${id}`,
    id: `marketplace-detail-${id}`,
    title,
    description: description.trim(),
  })
}

function detailMeta(plugin) {
  const marketplace = plugin.marketplace && typeof plugin.marketplace === "object" ? plugin.marketplace : {}
  const marketName = typeof marketplace.name === "string" ? marketplace.name : ""
  const marketDisplay =
    typeof marketplace.displayName === "string" && marketplace.displayName.trim() !== ""
      ? marketplace.displayName.trim()
      : marketName
  const marketplaceText =
    marketDisplay !== "" && marketName !== "" && marketDisplay !== marketName
      ? `${marketDisplay} (${marketName})`
      : marketDisplay || marketName
  const tags = Array.isArray(plugin.tags)
    ? plugin.tags.filter((tag) => typeof tag === "string" && tag.trim() !== "").join(", ")
    : ""
  const rows = [
    detailRow("marketplace", copy.fieldMarketplace, marketplaceText),
    detailRow("plugin", copy.fieldPlugin, plugin.name),
    detailRow("version", copy.fieldVersion, plugin.version),
    detailRow("author", copy.fieldAuthor, plugin.author),
    detailRow("category", copy.fieldCategory, plugin.category),
    detailRow("tags", copy.fieldTags, tags),
    detailRow("source", copy.fieldSource, plugin.source),
    detailRow(
      "installed-spec",
      copy.fieldInstalledSpec,
      plugin.installed ? plugin.installedSpec : undefined,
    ),
    detailRow(
      "manual-url",
      copy.fieldManualUrl,
      plugin.manual ? plugin.manualInstallUrl : undefined,
    ),
  ].filter(Boolean)

  if (rows.length === 0) return null
  return ui.settingsList({ key: "marketplace-detail-info", w: "full", title: copy.detailsTitle }, rows)
}

function detailLinks(plugin, actions) {
  const candidates = [
    { key: "repository", label: copy.repository, url: plugin.repository, icon: "github" },
    { key: "homepage", label: copy.homepage, url: plugin.homepage, icon: "globe" },
  ]
  const buttons = []
  for (const candidate of candidates) {
    const safe = state.safeHttpUrl(candidate.url)
    if (!safe) continue
    buttons.push(
      ui.button({
        key: `plugin-detail-link:${candidate.key}`,
        text: candidate.label,
        variant: "outline",
        size: "small",
        icon: candidate.icon,
        help: safe,
        onPress: () => actions.openLink(safe),
      }),
    )
  }
  if (buttons.length === 0) return null
  return ui.row({ key: "plugin-detail-links", w: "full", gap: 8, align: "center", wrap: true }, buttons)
}

function pluginDetail(plugin, model, actions) {
  const title = pluginTitle(plugin)
  const busy = model.busy !== undefined || model.loading
  const installing = model.busy === `install:${plugin.id}`
  const uninstalling = model.busy === `uninstall:${plugin.id}`
  const updating = model.busy === `update:${plugin.id}`
  const configurable =
    plugin.installed &&
    !plugin.manual &&
    configuration.normalizeFields(plugin.configuration).length > 0

  const actionsRow = [
    ui.button({
      key: "plugin-detail-back",
      text: copy.back,
      variant: "ghost",
      size: "small",
      icon: "arrow-left",
      onPress: () => actions.clearSelection(),
    }),
  ]

  if (plugin.manual) {
    actionsRow.push(
      ui.button({
        key: "plugin-detail-manual-install",
        text: copy.manualInstall,
        variant: "primary",
        size: "small",
        icon: "globe",
        disabled: busy,
        onPress: () => actions.openManual(plugin),
      }),
    )
  } else if (plugin.installed) {
    if (configurable) {
      actionsRow.push(
        ui.button({
          key: "plugin-detail-configure",
          text: copy.configure,
          variant: "neutral",
          size: "small",
          icon: "sliders",
          disabled: busy,
          onPress: () => actions.configure(plugin),
        }),
      )
    }
    actionsRow.push(
      ui.button({
        key: "plugin-detail-update",
        text: copy.update,
        variant: "neutral",
        size: "small",
        icon: "refresh",
        loading: updating,
        disabled: busy,
        onPress: () => actions.update(plugin),
      }),
      ui.button({
        key: "plugin-detail-uninstall",
        text: copy.uninstall,
        variant: "danger",
        size: "small",
        icon: "trash",
        loading: uninstalling,
        disabled: busy,
        onPress: () => actions.uninstall(plugin),
      }),
    )
  } else {
    actionsRow.push(
      ui.button({
        key: "plugin-detail-install",
        text: copy.install,
        variant: "primary",
        size: "small",
        icon: "download",
        loading: installing,
        disabled: busy,
        onPress: () => actions.install(plugin),
      }),
    )
  }

  const links = detailLinks(plugin, actions)
  const meta = detailMeta(plugin)
  const children = [
    ui.row(
      { key: "plugin-detail-header", w: "full", gap: 8, align: "center", wrap: true },
      [
        ui.text(title, {
          key: "plugin-detail-title",
          ...HEADING,
          grow: 1,
          minW: 0,
        }),
        ...badges(plugin),
      ],
    ),
    ui.text(plugin.name, {
      key: "plugin-detail-name",
      ...MUTED,
      mono: true,
    }),
    ui.text(pluginDescription(plugin), {
      key: "plugin-detail-description",
      ...BODY,
    }),
    ...(plugin.manual
      ? [
          ui.text(copy.manualHint, {
            key: "plugin-detail-manual-hint",
            ...MUTED,
          }),
        ]
      : []),
    ui.row(
      { key: "plugin-detail-actions", w: "full", gap: 8, align: "center", wrap: true },
      actionsRow,
    ),
    ...(links ? [links] : []),
    ...(meta ? [meta] : []),
  ]

  return ui.col({ key: "plugin-detail", w: "full", gap: 12 }, children)
}

function pluginList(plugins, model, actions) {
  const query = model.searchEditor ? model.searchEditor.Text() : ""
  const marketplace =
    typeof model.marketplaceFilter === "string" && model.marketplaceFilter !== ""
      ? model.marketplaceFilter
      : "all"
  const options = marketplaceOptions(plugins)
  const activeMarketplace = options.some((option) => option.value === marketplace)
    ? marketplace
    : "all"
  const filtered = state.filterPlugins(plugins, query, activeMarketplace)

  const toolbar = ui.row(
    { key: "marketplace-browse-toolbar", w: "full", gap: 8, align: "end", wrap: true },
    [
      ui.field({
        key: "marketplace-search",
        editor: model.searchEditor,
        label: copy.searchLabel,
        placeholder: copy.searchPlaceholder,
        icon: "magnifying-glass",
        clearable: true,
        grow: 1,
        minW: 200,
        disabled: model.busy !== undefined,
      }),
      ui.select({
        key: "marketplace-filter",
        label: copy.marketplaceFilterLabel,
        value: activeMarketplace,
        options: options.map((option) => ({ value: option.value, label: option.label })),
        w: 220,
        disabled: model.busy !== undefined,
        onChange: (event) => {
          if (typeof event.value === "string") actions.setMarketplaceFilter(event.value)
        },
      }),
    ],
  )

  let content
  if (filtered.length === 0) {
    if (plugins.length === 0) {
      content = emptyState(
        "marketplace-browse-empty",
        copy.noPluginsTitle,
        copy.noPluginsDescription,
        ui.button({
          key: "marketplace-browse-open-sources",
          text: copy.openSources,
          variant: "neutral",
          size: "small",
          icon: "plus",
          onPress: () => actions.showSources(),
        }),
      )
    } else {
      content = emptyState(
        "marketplace-browse-no-matches",
        copy.noMatchesTitle,
        copy.noMatchesDescription,
        ui.button({
          key: "marketplace-browse-clear-filters",
          text: copy.clearFilters,
          variant: "neutral",
          size: "small",
          onPress: () => actions.clearFilters(),
        }),
      )
    }
  } else {
    content = ui.col(
      { key: "marketplace-plugin-list", w: "full", gap: 8 },
      filtered.map((plugin) => pluginCard(plugin, actions)),
    )
  }

  return ui.col(
    { key: "marketplace-browse-list", w: "full", gap: 12 },
    [toolbar, content],
  )
}

function render(model, actions) {
  if (!model.catalog && (model.loading || !model.error)) return loadingRow()
  if (!model.catalog) {
    return emptyState(
      "marketplace-browse-unavailable",
      copy.noCatalogData,
      copy.loadErrorTitle,
      ui.button({
        key: "marketplace-browse-retry",
        text: copy.retry,
        variant: "neutral",
        size: "small",
        icon: "refresh",
        onPress: () => {
          void actions.reload()
        },
      }),
    )
  }

  const plugins = Array.isArray(model.catalog.plugins) ? model.catalog.plugins : []
  const selected =
    typeof model.selectedId === "string"
      ? plugins.find((plugin) => plugin.id === model.selectedId)
      : undefined
  if (selected) return pluginDetail(selected, model, actions)

  const refreshing =
    typeof model.busy === "string" && model.busy.startsWith("refresh")
  const children = []
  if (refreshing) children.push(refreshRow())
  children.push(pluginList(plugins, model, actions))
  return ui.col({ key: "marketplace-browse", w: "full", gap: 12 }, children)
}

module.exports = {
  render,
  marketplaceOptions,
}
