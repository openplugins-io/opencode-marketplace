import { createRequire } from "node:module"
import Module from "node:module"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { afterEach, describe, expect, it, vi } from "vitest"

const requireFromHere = createRequire(import.meta.url)
const moduleApi = Module as any

const SOURCE_ID = "github:openplugins-io/marketplace"
const PLUGIN_ID = "opencode-autocompact@openplugins"
const SOURCE_SPEC = "github:openplugins-io/opencode-autocompact"
const guiDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../gui")

const originalTask = (globalThis as any).task
const cleanups: Array<() => void> = []

afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup()
  if (originalTask === undefined) delete (globalThis as any).task
  else (globalThis as any).task = originalTask
})

function source(overrides: Record<string, any> = {}) {
  return {
    id: SOURCE_ID,
    input: "openplugins-io/marketplace",
    kind: "github",
    displayName: "OpenPlugins",
    pluginCount: 1,
    fetchedAt: "2026-12-19T10:05:00.000Z",
    ...overrides,
  }
}

function plugin(overrides: Record<string, any> = {}) {
  return {
    id: PLUGIN_ID,
    name: "opencode-autocompact",
    displayName: "Autocompact",
    description: "Automatic compaction at a threshold",
    source: SOURCE_SPEC,
    version: "0.2.0",
    capabilities: ["server-write"],
    tags: ["context"],
    repository: "https://github.com/openplugins-io/opencode-autocompact",
    marketplace: {
      name: "openplugins",
      displayName: "OpenPlugins",
      sourceId: SOURCE_ID,
      input: "openplugins-io/marketplace",
    },
    installed: false,
    manual: false,
    ...overrides,
  }
}

function catalog(overrides: Record<string, any> = {}) {
  return {
    plugins: [plugin()],
    sources: [source()],
    warnings: [],
    ...overrides,
  }
}

function makeUi() {
  return new Proxy(
    {},
    {
      get(_target, type) {
        return (...args: any[]) => {
          if (type === "text") {
            return {
              __node: true,
              type: "text",
              content: args[0],
              props: args[1] && typeof args[1] === "object" ? args[1] : {},
              children: [],
            }
          }
          let props: Record<string, any> = {}
          const children: any[] = []
          for (const arg of args) {
            if (arg && typeof arg === "object" && arg.__node) children.push(arg)
            else if (Array.isArray(arg)) children.push(...arg.filter(Boolean))
            else if (arg && typeof arg === "object") props = { ...props, ...arg }
          }
          return {
            __node: true,
            type: String(type),
            props,
            children,
          }
        }
      },
    },
  )
}

function makeSignal() {
  const listeners: Array<(...args: any[]) => void> = []
  let version = 0
  return {
    Version: () => version,
    Fire: (...args: any[]) => {
      version += 1
      for (const listener of [...listeners]) listener(...args)
    },
    Connect: (callback: (...args: any[]) => void) => {
      listeners.push(callback)
      return { Connected: true, Disconnect: () => undefined }
    },
  }
}

function makeEditor(initial = "") {
  let text = initial
  let version = 0
  const changed = makeSignal()
  return {
    Text: () => text,
    SetText: (next: string) => {
      text = next
      version += 1
      changed.Fire(text)
    },
    Version: () => version,
    Changed: changed,
    Focus: () => undefined,
    Blur: () => undefined,
    SelectAll: () => undefined,
    Insert: (value: string) => {
      text += value
      version += 1
      changed.Fire(text)
    },
    Undo: () => undefined,
    Redo: () => undefined,
  }
}

function makeView() {
  const cache = new Map<string, { version: any; node: any }>()
  return {
    dark: false,
    reducedMotion: false,
    Memo(key: string, version: any, build: () => any) {
      const hit = cache.get(key)
      if (hit && hit.version === version) return hit.node
      const node = build()
      cache.set(key, { version, node })
      return node
    },
    Handler(callback: any) {
      return callback
    },
  }
}

function walk(node: any, visit: (node: any) => void) {
  if (!node || typeof node !== "object") return
  visit(node)
  for (const child of node.children || []) walk(child, visit)
}

function findByKey(node: any, key: string) {
  let found: any
  walk(node, (item) => {
    if (!found && item.props && item.props.key === key) found = item
  })
  return found
}

function collectText(node: any) {
  const parts: string[] = []
  walk(node, (item) => {
    if (typeof item.content === "string" || typeof item.content === "number") {
      parts.push(String(item.content))
    }
    for (const field of ["text", "title", "description", "label", "placeholder"]) {
      if (typeof item.props?.[field] === "string") parts.push(item.props[field])
    }
  })
  return parts.join("\n")
}

function okRpc(output: any) {
  return { ok: true, status: 200, text: "", json: { output } }
}

function setupGui(options: Record<string, any> = {}) {
  const scheduled: Array<() => void> = []
  const fakeTask = {
    signal: { aborted: false },
    delay(_seconds: number, callback: () => void) {
      scheduled.push(callback)
      return { cancel() {} }
    },
    spawn(callback: () => void) {
      void Promise.resolve().then(callback)
      return { cancel() {} }
    },
    defer(callback: () => void) {
      return fakeTask.spawn(callback)
    },
    wait: async () => 0,
    cancel() {},
  }
  ;(globalThis as any).task = fakeTask

  const ui = makeUi()
  let setupWindow: ((ctx: any) => void) | null = null
  const pluginLib = {
    defineWindow(fn: (ctx: any) => void) {
      setupWindow = fn
      return { __opencodeBrand: "PluginHalf", half: "window" }
    },
  }

  const originalLoad = moduleApi._load
  let exported: any
  moduleApi._load = function (request: string, parent: any, isMain: boolean) {
    if (request === "@opencode/ui") return ui
    if (request === "@opencode/plugin") return pluginLib
    return originalLoad.apply(this, arguments)
  }
  try {
    for (const key of Object.keys(moduleApi._cache)) {
      if (key.startsWith(guiDir + path.sep)) delete moduleApi._cache[key]
    }
    exported = requireFromHere("../gui/init.js")
  } finally {
    moduleApi._load = originalLoad
  }
  expect(exported).toMatchObject({ half: "window" })
  expect(typeof setupWindow).toBe("function")

  const runtime = { installedSpecs: [...(options.installedSpecs ?? [])] }
  const routeSignal = makeSignal()
  let route = options.route ?? { kind: "home" }
  const app = {
    Route: () => route,
    RouteChanged: routeSignal,
    go(next: Record<string, any>) {
      route = next
      routeSignal.Fire()
    },
  }
  const services: Record<string, any> = {
    Server: {
      RequestAsync: vi.fn(async (..._args: any[]): Promise<any> => ({
        ok: true,
        status: 200,
        text: "",
        json: {
          data: [
            {
              type: "document",
              info: { plugins: [...runtime.installedSpecs] },
            },
          ],
        },
      })),
      RpcAsync: vi.fn(async (..._args: any[]): Promise<any> =>
        okRpc(options.catalog ?? catalog()),
      ),
    },
    Servers: { Current: () => "local" },
    Sessions: { Routed: () => null },
    Layout: { OpenSettings: vi.fn() },
    Dialog: {
      ConfirmAsync: vi.fn(async () => true),
      Open: vi.fn(),
      Close: vi.fn(),
    },
    Toast: { Success: vi.fn(), Error: vi.fn() },
    System: { OpenExternal: vi.fn() },
    App: app,
  }
  const editors: any[] = []
  const contributions: Record<string, any> = {}
  let disposing: ((reason?: string) => void) | null = null
  const ctx = {
    options: {},
    GetService(name: string) {
      return services[name]
    },
    CreateSignal: () => makeSignal(),
    CreateEditor: (initial = "") => {
      const editor = makeEditor(initial)
      editors.push(editor)
      return editor
    },
    AddSettingsPage(spec: any) {
      contributions.settings = spec
      return { Withdraw() {}, Refresh() {} }
    },
    AddCommand(spec: any) {
      contributions.command = spec
      return { Withdraw() {}, Refresh() {} }
    },
    AddDialog(spec: any) {
      contributions.dialogs = contributions.dialogs || {}
      contributions.dialogs[spec.id] = spec
      if (spec.id === "install-plugin") contributions.dialog = spec
      return { Withdraw() {}, Refresh() {} }
    },
    Disposing: {
      Connect(callback: (reason?: string) => void) {
        disposing = callback
        return { Connected: true, Disconnect: () => undefined }
      },
    },
  }
  const runSetup = setupWindow as unknown as (ctx: any) => void
  runSetup(ctx)
  expect(contributions.settings).toBeTruthy()
  expect(contributions.command).toBeTruthy()

  const view = makeView()
  const env = {
    services,
    contributions,
    app,
    view,
    editors,
    searchEditor: editors[0],
    sourceEditor: editors[1],
    render() {
      return contributions.settings.render(view, {})
    },
    renderActions() {
      return contributions.settings.renderActions(view)
    },
    async settle() {
      for (let index = 0; index < 4; index += 1) {
        for (const callback of scheduled.splice(0)) callback()
        await new Promise((resolve) => setTimeout(resolve, 0))
      }
    },
    dispose() {
      disposing?.("reload")
    },
  }
  cleanups.push(() => env.dispose())
  return env
}

describe("marketplace GUI smoke", () => {
  it("registers the settings page and /marketplace command", () => {
    const env = setupGui()
    expect(env.contributions.settings).toMatchObject({
      id: "marketplace",
      title: "Marketplace",
      icon: "status",
    })
    expect(env.contributions.settings.entries).toHaveLength(2)
    expect(env.contributions.command).toMatchObject({
      id: "open",
      title: "Open Marketplace",
      slash: { name: "marketplace" },
    })
    env.contributions.command.run()
    expect(env.services.Layout.OpenSettings).toHaveBeenCalledWith("marketplace")
  })

  it("renders loading, browse, detail, and sources views from the RPC catalog", async () => {
    const env = setupGui({
      installedSpecs: [`${SOURCE_SPEC}#main`],
      catalog: catalog({
        plugins: [
          plugin({ installed: true, installedSpec: `${SOURCE_SPEC}#main` }),
          plugin({
            id: "manual@openplugins",
            name: "manual",
            displayName: "Manual Plugin",
            source: undefined,
            manual: true,
            manualInstallUrl: "https://example.com/manual",
          }),
        ],
      }),
    })
    const loading = env.render()
    expect(loading).toBeTruthy()
    expect(collectText(loading)).toContain("Loading marketplaces…")

    await env.settle()
    const browse = env.render()
    expect(findByKey(browse, `plugin-card:${PLUGIN_ID}`)).toBeTruthy()
    expect(collectText(browse)).toContain("Autocompact")
    expect(collectText(browse)).toContain("Installed")
    expect(collectText(browse)).toContain("OpenPlugins")
    const actions = env.renderActions()
    expect(findByKey(actions, "marketplace-refresh")).toBeTruthy()

    findByKey(browse, `plugin-card:${PLUGIN_ID}`).props.onPress({})
    const detail = env.render()
    expect(collectText(detail)).toContain("Plugin details")
    expect(collectText(detail)).toContain(SOURCE_SPEC)
    expect(findByKey(detail, "plugin-detail-update")).toBeTruthy()
    expect(findByKey(detail, "plugin-detail-uninstall")).toBeTruthy()
    expect(findByKey(detail, "plugin-detail-link:repository")).toBeTruthy()

    findByKey(detail, "marketplace-tabs").props.onChange({ value: "sources" })
    const sourcesView = env.render()
    expect(collectText(sourcesView)).toContain("Added marketplaces")
    expect(collectText(sourcesView)).toContain("openplugins-io/marketplace")
    expect(collectText(sourcesView)).toContain("Last fetched")
    expect(findByKey(sourcesView, `source-card:${SOURCE_ID}`)).toBeTruthy()
    expect(findByKey(sourcesView, "source-add-field")).toBeTruthy()
  })

  it("shows source plugin counts alongside refresh errors", async () => {
    const env = setupGui({
      catalog: catalog({
        sources: [source({ pluginCount: 3, error: "refresh timeout" })],
      }),
    })
    env.render()
    await env.settle()
    const browse = env.render()
    findByKey(browse, "marketplace-tabs").props.onChange({ value: "sources" })
    const view = env.render()
    expect(collectText(view)).toContain("3 plugins")
    expect(collectText(view)).toContain("refresh timeout")
    expect(findByKey(view, `source-status-text:${SOURCE_ID}`)).toBeTruthy()
  })

  it("opens the native-style install dialog, renders metadata, and wires cancel and confirm", async () => {
    const installedSpecs: string[] = []
    const freshSource = () => source({ fetchedAt: new Date(Date.now() + 60_000).toISOString() })
    const env = setupGui({
      route: { kind: "home" },
      catalog: catalog({ sources: [freshSource()] }),
    })
    env.services.Server.RequestAsync.mockImplementation(async () => ({
      ok: true,
      status: 200,
      text: "",
      json: {
        data: [
          {
            type: "document",
            info: { plugins: [...installedSpecs] },
          },
        ],
      },
    }))
    env.services.Server.RpcAsync.mockImplementation(async (_id: string, method: string) => {
      if (method === "list") {
        const spec = installedSpecs[0]
        return okRpc(
          catalog({
            plugins: [plugin(spec ? { installed: true, installedSpec: spec } : {})],
            sources: [freshSource()],
          }),
        )
      }
      if (method === "install") {
        installedSpecs.push(`${SOURCE_SPEC}#main`)
        return okRpc({
          ok: true,
          exitCode: 0,
          stdout: "installed ok",
          stderr: "",
          timedOut: false,
        })
      }
      throw new Error(`unexpected RPC ${method}`)
    })

    env.render()
    await env.settle()
    const browse = env.render()
    findByKey(browse, `plugin-card:${PLUGIN_ID}`).props.onPress({})
    const detail = env.render()
    findByKey(detail, "plugin-detail-install").props.onPress()
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(env.contributions.dialog).toMatchObject({
      id: "install-plugin",
      title: "Install plugin",
      size: "normal",
    })
    expect(typeof env.contributions.dialog.onDismiss).toBe("function")
    expect(env.services.Dialog.Open).toHaveBeenCalledTimes(1)
    const [dialogId, prompt] = env.services.Dialog.Open.mock.calls[0] as [string, any]
    expect(dialogId).toBe("install-plugin")
    expect(prompt).toMatchObject({
      title: "Autocompact",
      name: "opencode-autocompact",
      description: "Automatic compaction at a threshold",
      version: "0.2.0",
      source: SOURCE_SPEC,
      marketplace: "OpenPlugins (openplugins)",
      marketplaceInput: "openplugins-io/marketplace",
      capabilities: ["server-write"],
    })

    const dialogView = env.contributions.dialog.render(env.view, { data: prompt })
    const text = collectText(dialogView)
    expect(text).toContain('Install plugin "Autocompact"?')
    expect(text).toContain("Autocompact 0.2.0 requests the capabilities below")
    expect(text).toContain("Automatic compaction at a threshold")
    expect(text).toContain(`Package · ${SOURCE_SPEC}`)
    expect(text).toContain("Marketplace: OpenPlugins (openplugins) · openplugins-io/marketplace")
    expect(text).toContain("Requested capabilities")
    expect(text).toContain("Send actions and mutations to OpenCode servers")
    expect(text).toContain("server-write")
    expect(text).toContain("plugin.toml")
    expect(text).toContain("privileges")
    expect(findByKey(dialogView, "install-dialog-header").props.badge).toBe("Package")
    expect(findByKey(dialogView, "install-dialog-capabilities-badge").props.text).toBe("1")
    expect(findByKey(dialogView, "install-dialog-capability:server-write")).toBeTruthy()
    expect(findByKey(dialogView, "install-dialog-cancel").props.text).toBe("Not now")
    expect(findByKey(dialogView, "install-dialog-confirm").props.text).toBe("Install")

    findByKey(dialogView, "install-dialog-cancel").props.onPress()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(env.services.Dialog.Close).toHaveBeenCalledTimes(1)
    expect(
      env.services.Server.RpcAsync.mock.calls.filter((call: any[]) => call[1] === "install"),
    ).toHaveLength(0)

    findByKey(detail, "plugin-detail-install").props.onPress()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(env.services.Dialog.Open).toHaveBeenCalledTimes(2)
    const secondPrompt = env.services.Dialog.Open.mock.calls[1]?.[1]
    const secondView = env.contributions.dialog.render(env.view, { data: secondPrompt })
    findByKey(secondView, "install-dialog-confirm").props.onPress()
    await new Promise((resolve) => setTimeout(resolve, 0))
    await env.settle()
    expect(
      env.services.Server.RpcAsync.mock.calls.filter((call: any[]) => call[1] === "install"),
    ).toHaveLength(1)
    expect(collectText(env.render())).toContain("Plugin installed: Autocompact")
  })

  it("falls back to a post-download capabilities notice when manifest capabilities are absent", () => {
    const env = setupGui()
    const view = env.contributions.dialog.render(env.view, {
      data: {
        title: "Plain Plugin",
        name: "plain-plugin",
        source: "github:org/plain-plugin",
        marketplace: "OpenPlugins (openplugins)",
        marketplaceInput: "openplugins-io/marketplace",
        capabilities: [],
      },
    })
    const text = collectText(view)
    expect(text).toContain("Plain Plugin will be installed through the OpenCode CLI")
    expect(findByKey(view, "install-dialog-capabilities-badge").props.text).toBe(
      "Checked after download",
    )
    expect(text).toContain("plugin.toml")
    expect(text).toContain("privileges")
  })

  it("renders the empty marketplace state", async () => {
    const env = setupGui({
      catalog: catalog({ plugins: [], sources: [] }),
    })
    env.render()
    await env.settle()
    const empty = env.render()
    expect(collectText(empty)).toContain("No plugins found")
    expect(findByKey(empty, "marketplace-browse-open-sources")).toBeTruthy()
  })

  it("renders the load-error state with retry", async () => {
    const env = setupGui()
    env.services.Server.RpcAsync.mockResolvedValue({
      ok: false,
      status: 500,
      text: "",
      json: { message: "catalog unavailable" },
    })
    env.render()
    await env.settle()
    const failed = env.render()
    expect(collectText(failed)).toContain("Could not load the marketplace")
    expect(collectText(failed)).toContain("catalog unavailable")
    expect(findByKey(failed, "marketplace-browse-retry")).toBeTruthy()
  })

  it("opens installed plugin configuration with a masked dialog", async () => {
    const freshSource = () => source({ fetchedAt: new Date(Date.now() + 60_000).toISOString() })
    const configPlugin = plugin({
      id: "htb-mcp@openplugins",
      name: "htb-mcp",
      displayName: "HTB MCP",
      description: "MCP server for Hack The Box",
      source: "github:openplugins-io/htb-mcp",
      version: "0.4.0",
      capabilities: ["process", "network"],
      configuration: {
        fields: [
          {
            name: "HTB_TOKEN",
            label: "HTB App Token",
            description: "Create an App Token in Hack The Box under Settings → App Tokens.",
            type: "secret",
            required: true,
          },
          {
            name: "HTB_SESSION_COOKIE",
            label: "Session cookie",
            description: "Optional cookie header.",
            type: "secret",
            required: false,
          },
        ],
      },
    })
    const env = setupGui({
      route: { kind: "home" },
      catalog: catalog({ plugins: [configPlugin], sources: [freshSource()] }),
    })
    env.services.Server.RequestAsync.mockImplementation(async () => ({
      ok: true,
      status: 200,
      text: "",
      json: {
        data: [
          {
            type: "document",
            info: { plugins: ["github:openplugins-io/htb-mcp#main"] },
          },
        ],
      },
    }))
    env.services.Server.RpcAsync.mockImplementation(async (rpcId: string, method: string) => {
      if (rpcId === "openplugins-marketplace" && method === "list") {
        return okRpc(
          catalog({
            plugins: [
              {
                ...configPlugin,
                installed: true,
                installedSpec: "github:openplugins-io/htb-mcp#main",
              },
            ],
            sources: [freshSource()],
          }),
        )
      }
      if (rpcId === "htb-mcp" && method === "status") {
        return okRpc({
          configured: false,
          editable: true,
          saved: [],
          values: {},
          missing: ["HTB_TOKEN"],
          note: "",
        })
      }
      throw new Error(`unexpected RPC ${rpcId}/${method}`)
    })
    env.render()
    await env.settle()
    const browse = env.render()
    findByKey(browse, "plugin-card:htb-mcp@openplugins").props.onPress({})
    const detail = env.render()
    findByKey(detail, "plugin-detail-configure").props.onPress()
    await env.settle()

    expect(env.services.Dialog.Open).toHaveBeenCalledWith("configure-plugin", {})
    const dialog = env.contributions.dialogs["configure-plugin"]
    expect(dialog.title).toBe("Configure plugin")
    expect(typeof dialog.onDismiss).toBe("function")
    const dialogView = dialog.render(env.view)
    const text = collectText(dialogView)
    expect(text).toContain("Configure HTB MCP")
    expect(text).toContain("From OpenPlugins (openplugins) · openplugins-io/marketplace")
    expect(text).toContain("github:openplugins-io/htb-mcp")
    expect(text).toContain("HTB App Token *")
    expect(text).toContain("Create an App Token in Hack The Box under Settings → App Tokens.")
    expect(text).toContain("Session cookie")
    const token = findByKey(dialogView, "configure-field:HTB_TOKEN")
    expect(findByKey(dialogView, "configure-field-label:HTB_TOKEN")?.content).toBe("HTB App Token *")
    expect(token.props.secure).toBe(true)
    expect(token.props.label).toBe("HTB App Token *")
    const cookie = findByKey(dialogView, "configure-field:HTB_SESSION_COOKIE")
    expect(findByKey(dialogView, "configure-field-label:HTB_SESSION_COOKIE")?.content).toBe(
      "Session cookie",
    )
    expect(cookie.props.secure).toBe(true)
    expect(findByKey(dialogView, "configure-dialog-save").props.text).toBe("Save")
    expect(findByKey(dialogView, "configure-dialog-cancel").props.text).toBe("Not now")
  })

  it("renders non-editable configuration as a note without editable fields", async () => {
    const freshSource = () => source({ fetchedAt: new Date(Date.now() + 60_000).toISOString() })
    const configPlugin = plugin({
      id: "htb-mcp@openplugins",
      name: "htb-mcp",
      displayName: "HTB MCP",
      source: "github:openplugins-io/htb-mcp",
      configuration: {
        fields: [{ name: "HTB_TOKEN", label: "HTB App Token", type: "secret", required: true }],
      },
    })
    const env = setupGui({
      route: { kind: "home" },
      catalog: catalog({ plugins: [configPlugin], sources: [freshSource()] }),
    })
    env.services.Server.RequestAsync.mockImplementation(async () => ({
      ok: true,
      status: 200,
      text: "",
      json: {
        data: [
          {
            type: "document",
            info: { plugins: ["github:openplugins-io/htb-mcp#main"] },
          },
        ],
      },
    }))
    env.services.Server.RpcAsync.mockImplementation(async (rpcId: string, method: string) => {
      if (rpcId === "openplugins-marketplace" && method === "list") {
        return okRpc(
          catalog({
            plugins: [
              {
                ...configPlugin,
                installed: true,
                installedSpec: "github:openplugins-io/htb-mcp#main",
              },
            ],
            sources: [freshSource()],
          }),
        )
      }
      if (rpcId === "htb-mcp" && method === "status") {
        return okRpc({
          configured: false,
          editable: false,
          saved: [],
          values: {},
          missing: [],
          note: "htb is configured in opencode.json; edit it there instead.",
        })
      }
      throw new Error(`unexpected RPC ${rpcId}/${method}`)
    })
    env.render()
    await env.settle()
    findByKey(env.render(), "plugin-card:htb-mcp@openplugins").props.onPress({})
    findByKey(env.render(), "plugin-detail-configure").props.onPress()
    await env.settle()
    const dialogView = env.contributions.dialogs["configure-plugin"].render(env.view)
    expect(collectText(dialogView)).toContain(
      "htb is configured in opencode.json; edit it there instead.",
    )
    expect(findByKey(dialogView, "configure-field:HTB_TOKEN")).toBeUndefined()
    expect(findByKey(dialogView, "configure-dialog-save")).toBeUndefined()
    expect(findByKey(dialogView, "configure-dialog-cancel").props.text).toBe("Close")
  })

  it("reloads installed state when returning to the Marketplace settings page", async () => {
    const env = setupGui({
      route: { kind: "home" },
      installedSpecs: [],
      catalog: catalog({
        sources: [source({ fetchedAt: new Date(Date.now() + 60_000).toISOString() })],
      }),
    })
    env.render()
    await env.settle()
    const initialRequests = env.services.Server.RequestAsync.mock.calls.length
    const initialLists = env.services.Server.RpcAsync.mock.calls.filter(
      (call: any[]) => call[1] === "list",
    ).length
    expect(initialRequests).toBeGreaterThanOrEqual(1)
    expect(initialLists).toBeGreaterThanOrEqual(1)

    env.app.go({ kind: "home" })
    env.app.go({ kind: "settings", settingsPage: "openplugins-marketplace:marketplace" })
    await env.settle()

    expect(env.services.Server.RequestAsync.mock.calls.length).toBe(initialRequests + 1)
    expect(
      env.services.Server.RpcAsync.mock.calls.filter((call: any[]) => call[1] === "list"),
    ).toHaveLength(initialLists + 1)
  })
})
