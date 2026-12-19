"use strict"

function pad2(value) {
  return String(value).padStart(2, "0")
}

function formatFetchedAt(value) {
  if (typeof value !== "string" || value.trim() === "") return "Never"
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return "Never"
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(
    date.getUTCDate(),
  )} ${pad2(date.getUTCHours())}:${pad2(date.getUTCMinutes())} UTC`
}

const CAPABILITY_LABELS = Object.freeze({
  "clipboard-read": "Read content from your clipboard",
  embeds: "Open and control embedded web views and browser tabs",
  microphone: "Record audio from your microphone",
  network: "Send HTTP and WebSocket network requests",
  power: "Keep the display or system awake",
  process: "Run local programs and handle credential prompts",
  secrets: "Read and store secrets in the system keychain",
  "server-rpc": "Call server plugin RPC methods",
  "server-write": "Send actions and mutations to OpenCode servers",
  servers: "Add server sources and switch connected servers",
  shaders: "Run custom GPU fragment shaders (WGSL) and whole-window color filters",
  terminal: "Create and control workspace terminals",
  windows: "Open and control auxiliary app windows",
  "workspace-write": "Create, edit, delete, or export workspace files",
})

function capabilityLabel(id) {
  if (typeof id !== "string" || id === "") return typeof id === "string" ? id : ""
  return Object.prototype.hasOwnProperty.call(CAPABILITY_LABELS, id) ? CAPABILITY_LABELS[id] : id
}

function formatCommandOutput(result) {
  if (!result || typeof result !== "object") return "No command output."
  const sections = []
  const stdout = typeof result.stdout === "string" ? result.stdout.trim() : ""
  const stderr = typeof result.stderr === "string" ? result.stderr.trim() : ""
  if (stdout !== "") sections.push(stdout)
  if (stderr !== "") sections.push(stderr)
  if (result.timedOut === true) {
    sections.push("The command timed out.")
  } else if (result.ok !== true) {
    const error = typeof result.error === "string" ? result.error.trim() : ""
    if (error !== "") sections.push(error)
    else if (typeof result.exitCode === "number") {
      sections.push(`Exited with code ${result.exitCode}.`)
    } else sections.push("The command failed.")
  }
  if (sections.length === 0) {
    return result.ok === true ? "Command completed." : "The command failed."
  }
  return sections.join("\n")
}

module.exports = Object.freeze({
  pageTitle: "Marketplace",
  pageDescription:
    "Browse plugins from added marketplaces, install them through the OpenCode CLI, and manage your sources.",
  commandOpen: "Open Marketplace",
  commandDescription: "Browse and install plugins from added marketplaces",
  entryBrowseTitle: "Browse marketplace plugins",
  entryBrowseDescription: "Search and filter plugins from all added marketplaces.",
  entrySourcesTitle: "Marketplace sources",
  entrySourcesDescription: "Add, refresh, or remove marketplace sources.",

  tabBrowse: "Browse",
  tabSources: "Sources",

  loading: "Loading marketplaces…",
  refreshing: "Refreshing marketplaces…",
  loadErrorTitle: "Could not load the marketplace",
  retry: "Try again",
  noCatalogData: "No marketplace data is available yet.",

  searchLabel: "Search plugins",
  searchPlaceholder: "Search plugins, tags, marketplaces",
  marketplaceFilterLabel: "Marketplace",
  allMarketplaces: "All marketplaces",
  noPluginsTitle: "No plugins found",
  noPluginsDescription: "Add a marketplace source in Sources to discover plugins.",
  noMatchesTitle: "No plugins match your filters",
  noMatchesDescription: "Try a different search or marketplace filter.",
  clearFilters: "Clear filters",
  openSources: "Open Sources",
  noDescription: "No description provided.",

  back: "Back to plugins",
  detailsTitle: "Plugin details",
  fieldDescription: "Description",
  fieldMarketplace: "Marketplace",
  fieldPlugin: "Plugin",
  fieldVersion: "Version",
  fieldAuthor: "Author",
  fieldCategory: "Category",
  fieldTags: "Tags",
  fieldSource: "Install source",
  fieldInstalledSpec: "Installed spec",
  fieldManualUrl: "Installation page",
  installed: "Installed",
  manualBadge: "Manual install",
  manualHint:
    "This plugin cannot be installed by the OpenCode CLI yet. Open its installation page to follow the manual steps.",
  manualInstall: "Manual install",
  repository: "Repository",
  homepage: "Homepage",
  install: "Install",
  update: "Update",
  uninstall: "Uninstall",
  installWarning:
    "Plugins run with your user privileges and can read, modify, or delete files and access the network. Only install plugins you trust.",
  installConfirm: "Install",
  installDialogTitle: "Install plugin",
  installDialogBadge: "Package",
  installDialogSourceLabel: "Source",
  installDialogPackagePrefix: "Package · ",
  installDialogMarketplaceLabel: "Marketplace: ",
  installDialogCapabilitiesTitle: "Requested capabilities",
  installDialogCapabilitiesBadge: "Checked after download",
  installDialogCapabilitiesNote:
    "OpenCode inspects the downloaded package's plugin.toml and asks you to approve its declared capabilities before enabling it.",
  installDialogCapabilitiesFootnote:
    "Declared in the marketplace manifest; OpenCode verifies the installed package's plugin.toml before enabling it.",
  installDialogClose: "Close",
  installDialogNotNow: "Not now",
  installDialogHeading(title) {
    return `Install plugin "${title}"?`
  },
  installDialogIntro(title, version, hasCapabilities = false) {
    const label = `${title}${version !== "" ? ` ${version}` : ""}`
    if (hasCapabilities) {
      return `${label} requests the capabilities below. Only install plugins you trust.`
    }
    return `${label} will be installed through the OpenCode CLI. Only install plugins you trust.`
  },
  configure: "Configure",
  configureDialogPageTitle: "Configure plugin",
  configureDialogHeading(title) {
    return `Configure ${title}`
  },
  configureDialogIntro(title) {
    return `${title} needs these settings to connect.`
  },
  configureDialogSource(marketplaceLine, source) {
    const parts = []
    if (typeof marketplaceLine === "string" && marketplaceLine.trim() !== "") {
      parts.push(`From ${marketplaceLine.trim()}`)
    }
    if (typeof source === "string" && source.trim() !== "") parts.push(source.trim())
    return parts.join(" · ")
  },
  configureDialogClose: "Close",
  configureDialogNotNow: "Not now",
  configureSave: "Save",
  configureRetry: "Retry",
  configureLoading: "Loading settings…",
  configureSavedPlaceholder: "Saved — leave blank to keep",
  configureSecretPlaceholder: "Enter a value",
  configuredTitle: "Configuration saved",
  configuredText: "The plugin can now connect with the saved settings.",
  uninstallWarning:
    "Uninstalling removes this plugin from your OpenCode configuration. You can install it again later.",
  uninstallClearsSettingsWarning:
    "Saved settings for this plugin will be cleared before uninstall.",
  uninstallClearFailed(message) {
    return `Saved settings could not be cleared and may remain in local plugin storage: ${message}`
  },
  uninstallConfirm: "Uninstall",
  uninstallSpecMissing:
    "Could not determine the installed plugin spec. Refresh the marketplace catalog and try again.",
  updateSpecMissing:
    "Could not determine the installed plugin spec. Refresh the marketplace catalog and try again.",
  cancel: "Cancel",

  sourcesHeading: "Added marketplaces",
  addSourceTitle: "Add marketplace",
  addSourceDescription:
    "Add a GitHub repository (owner/repo), an HTTPS URL to a marketplace.json file, or a local folder path.",
  addSourceExamples:
    "Examples: owner/repo · https://example.com/marketplace.json · ~/path/to/marketplace",
  addSourceFieldLabel: "Marketplace source",
  addSourcePlaceholder: "owner/repo",
  addSourceButton: "Add marketplace",
  sourceRequired: "Enter a marketplace source.",
  sourcesEmptyTitle: "No marketplace sources",
  sourcesEmptyDescription:
    "Add a GitHub repository, manifest URL, or local folder above to browse its plugins.",
  sourceKindGithub: "GitHub",
  sourceKindUrl: "HTTPS URL",
  sourceKindLocal: "Local folder",
  lastFetched: "Last fetched",
  never: "Never",
  refresh: "Refresh",
  refreshAll: "Refresh all",
  remove: "Remove",
  warningTitle: "Warnings",
  removeSourceBody:
    "Removing this source hides its plugins from Browse and clears its cached manifest. Installed plugins are not uninstalled; they remain installed and active.",
  removeSourceConfirm: "Remove source",
  removeSourceHint:
    "Removing a marketplace source never uninstalls plugins you have already installed.",

  manualOpenFailedTitle: "Could not open manual install page",
  openLinkFailedTitle: "Could not open link",
  invalidLink: "This link is not a valid http(s) URL.",
  invalidManualLink:
    "This plugin's manual installation link is not a valid http(s) URL.",
  refreshFailedTitle: "Could not refresh marketplaces",
  refreshFinishedWithErrors: "Some sources could not be refreshed",
  refreshFinishedWithErrorsDescription:
    "Open Sources to see which marketplaces failed to refresh.",
  refreshSourceFailedTitle: "Could not refresh source",
  refreshSourceSuccessTitle: "Source refreshed",
  refreshedTitle: "Marketplace refreshed",
  addFailedTitle: "Could not add marketplace",
  addedTitle: "Marketplace added",
  removeFailedTitle: "Could not remove marketplace",
  removedTitle: "Marketplace removed",
  installFailedTitle: "Install failed",
  installedTitle: "Plugin installed",
  uninstallFailedTitle: "Uninstall failed",
  uninstalledTitle: "Plugin uninstalled",
  updateFailedTitle: "Update failed",
  updatedTitle: "Plugin updated",
  confirmFailedTitle: "Could not open confirmation",
  browserFailedTitle: "Could not open external link",

  capabilityLabel,
  formatFetchedAt,
  formatCommandOutput,
})
