import { createRequire } from "node:module"
import { describe, expect, it, vi } from "vitest"

const require = createRequire(import.meta.url)
const { createController } = require("../gui/controller.js")

const NOW = Date.parse("2026-12-19T10:10:00.000Z")
const SOURCE_ID = "github:openplugins-io/marketplace"
const PLUGIN_ID = "opencode-autocompact@openplugins"
const SOURCE_SPEC = "github:openplugins-io/opencode-autocompact"

function source(overrides: Record<string, any> = {}) {
  return {
    id: SOURCE_ID,
    input: "openplugins-io/marketplace",
    kind: "github",
    displayName: "OpenPlugins",
    pluginCount: 1,
    fetchedAt: "2026-12-19T10:09:00.000Z",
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
    tags: ["context"],
    capabilities: ["server-write"],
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

function ok(output: any) {
  return { ok: true, status: 200, text: "", json: { output } }
}

function fail(message: string) {
  return { ok: false, status: 400, text: "", json: { message } }
}

function command(overrides: Record<string, any> = {}) {
  return {
    ok: true,
    exitCode: 0,
    stdout: "",
    stderr: "",
    timedOut: false,
    ...overrides,
  }
}

function fakeEditor(initial = "") {
  let value = initial
  return {
    Text: () => value,
    SetText: (next: string) => {
      value = next
    },
    Version: () => 0,
  }
}

function setup(options: Record<string, any> = {}) {
  const searchEditor = fakeEditor()
  const sourceEditor = fakeEditor(options.sourceInput ?? "")
  const state = { installedSpecs: [...(options.installedSpecs ?? [])] }
  const onChange = vi.fn()
  const Server = {
    RequestAsync: vi.fn(async (..._args: any[]): Promise<any> => ({
      ok: true,
      status: 200,
      text: "",
      json: {
        data: [
          {
            type: "document",
            info: { plugins: [...state.installedSpecs] },
          },
        ],
      },
    })),
    RpcAsync: vi.fn(async (..._args: any[]): Promise<any> => ok(options.catalog ?? catalog())),
  }
  const Dialog = {
    ConfirmAsync: vi.fn(async (..._args: any[]): Promise<boolean> => options.confirm ?? true),
    Open: vi.fn(),
    Close: vi.fn(),
  }
  const Toast = { Success: vi.fn(), Error: vi.fn() }
  const System = { OpenExternal: vi.fn() }
  const controller = createController({
    Server,
    Servers: { Current: vi.fn(() => options.serverKey ?? "local") },
    Sessions: { Routed: vi.fn(() => options.routed ?? null) },
    System,
    Toast,
    Dialog,
    searchEditor,
    sourceEditor,
    onChange,
    wait: options.wait,
    now: () => NOW,
  })
  Dialog.Open.mockImplementation((id: string, data: any) => {
    if (options.autoResolveInstall === false) return
    queueMicrotask(() => {
      if (options.confirm === false) controller.actions.cancelInstall()
      else controller.actions.confirmInstall()
    })
  })
  return {
    controller,
    Server,
    Dialog,
    Toast,
    System,
    state,
    onChange,
    searchEditor,
    sourceEditor,
  }
}

async function flush() {
  await new Promise((resolve) => setTimeout(resolve, 0))
}

describe("marketplace gui controller", () => {
  it("loads installed specs from /api/config and lists the cached catalog", async () => {
    const env = setup({
      routed: { serverId: "remote-server" },
      serverKey: "local",
      installedSpecs: [`${SOURCE_SPEC}#main`],
      catalog: catalog({
        plugins: [plugin({ installed: true, installedSpec: `${SOURCE_SPEC}#main` })],
      }),
    })
    await env.controller.load()
    expect(env.Server.RequestAsync).toHaveBeenCalledWith("GET", "/api/config", null, {
      server: "remote-server",
    })
    expect(env.Server.RpcAsync).toHaveBeenCalledWith("openplugins-marketplace", "list", {
      installed: [`${SOURCE_SPEC}#main`],
    })
    expect(env.controller.model.catalog.plugins[0].installed).toBe(true)
    expect(env.controller.model.loading).toBe(false)
    expect(env.controller.model.busy).toBeUndefined()
    expect(env.onChange).toHaveBeenCalled()
  })

  it("shows the cached catalog then refreshes when a source is stale", async () => {
    const initial = catalog({
      sources: [source({ fetchedAt: "2026-12-19T09:00:00.000Z" })],
      plugins: [plugin({ name: "cached-plugin", displayName: "Cached" })],
    })
    const refreshed = catalog({
      sources: [source({ fetchedAt: "2026-12-19T10:09:00.000Z" })],
      plugins: [plugin({ name: "fresh-plugin", displayName: "Fresh" })],
    })
    const env = setup({ catalog: initial })
    env.Server.RpcAsync.mockImplementation(async (_id: string, method: string, input: any) => {
      if (method === "list") return ok(initial)
      if (method === "refresh") {
        expect(input).toEqual({ sourceId: null, installed: [] })
        return ok(refreshed)
      }
      throw new Error(`unexpected RPC ${method}`)
    })
    await env.controller.load()
    expect(env.Server.RpcAsync.mock.calls.map((call: any[]) => call[1])).toEqual([
      "list",
      "refresh",
    ])
    expect(env.controller.model.catalog.plugins[0].name).toBe("fresh-plugin")
    expect(env.Toast.Success).not.toHaveBeenCalled()
  })

  it("shows an inline error when loading the catalog fails", async () => {
    const env = setup()
    env.Server.RpcAsync.mockResolvedValue(fail("catalog unavailable"))
    await env.controller.load()
    expect(env.controller.model.error).toContain("catalog unavailable")
    expect(env.controller.model.loading).toBe(false)
    expect(env.controller.model.busy).toBeUndefined()
  })

  it("fails initial load without calling list when /api/config fails", async () => {
    const env = setup()
    env.Server.RequestAsync.mockResolvedValueOnce({
      ok: false,
      status: 503,
      text: "config endpoint offline",
    })
    await env.controller.load()
    expect(env.controller.model.error).toMatch(/could not read installed plugins/i)
    expect(env.controller.model.error).toContain("config endpoint offline")
    expect(env.controller.model.catalog).toBeUndefined()
    expect(
      env.Server.RpcAsync.mock.calls.filter((call: any[]) => call[1] === "list"),
    ).toHaveLength(0)
  })

  it("keeps installed state intact when /api/config fails on reload", async () => {
    const env = setup({
      installedSpecs: [`${SOURCE_SPEC}#main`],
      catalog: catalog({
        plugins: [plugin({ installed: true, installedSpec: `${SOURCE_SPEC}#main` })],
      }),
    })
    await env.controller.load()
    expect(env.controller.model.catalog.plugins[0].installed).toBe(true)
    const listCalls = env.Server.RpcAsync.mock.calls.filter(
      (call: any[]) => call[1] === "list",
    ).length
    env.Server.RequestAsync.mockResolvedValueOnce({
      ok: false,
      status: 500,
      text: "config endpoint down",
    })
    await env.controller.load()
    expect(env.controller.model.error).toMatch(/could not read installed plugins/i)
    expect(env.controller.model.error).toContain("config endpoint down")
    expect(env.controller.model.catalog.plugins[0].installed).toBe(true)
    expect(
      env.Server.RpcAsync.mock.calls.filter((call: any[]) => call[1] === "list"),
    ).toHaveLength(listCalls)
  })

  it("does not refresh with an empty installed list when reading config throws", async () => {
    const env = setup({
      installedSpecs: [`${SOURCE_SPEC}#main`],
      catalog: catalog({
        plugins: [plugin({ installed: true, installedSpec: `${SOURCE_SPEC}#main` })],
      }),
    })
    await env.controller.load()
    env.Server.RequestAsync.mockRejectedValueOnce(new Error("network down"))
    await env.controller.actions.refreshAll()
    expect(env.controller.model.notice).toMatchObject({ tone: "danger" })
    expect(env.controller.model.notice.text).toContain("network down")
    expect(
      env.Server.RpcAsync.mock.calls.filter((call: any[]) => call[1] === "refresh"),
    ).toHaveLength(0)
    expect(env.controller.model.catalog.plugins[0].installed).toBe(true)
  })

  it("clears the load error after a successful refresh", async () => {
    const env = setup()
    env.Server.RequestAsync.mockResolvedValueOnce({
      ok: false,
      status: 503,
      text: "offline",
    })
    await env.controller.load()
    expect(env.controller.model.error).toContain("offline")
    await env.controller.actions.refreshAll()
    expect(env.controller.model.catalog).toBeDefined()
    expect(env.controller.model.error).toBeUndefined()
  })

  it("confirms install with the exact source, runs the RPC, and refreshes installed state", async () => {
    const env = setup({ installedSpecs: [] })
    env.Server.RpcAsync.mockImplementation(async (_id: string, method: string, input: any) => {
      if (method === "list") {
        const spec = env.state.installedSpecs[0]
        return ok(
          catalog({
            plugins: [
              plugin(spec ? { installed: true, installedSpec: spec } : {}),
            ],
          }),
        )
      }
      if (method === "install") {
        expect(input).toEqual({ marketplace: "openplugins", name: "opencode-autocompact" })
        env.state.installedSpecs = [`${SOURCE_SPEC}#v1`]
        return ok(command({ stdout: "installed ok" }))
      }
      throw new Error(`unexpected RPC ${method}`)
    })
    await env.controller.load()
    const target = env.controller.model.catalog.plugins[0]
    await env.controller.actions.install(target)

    expect(env.Dialog.ConfirmAsync).not.toHaveBeenCalled()
    expect(env.Dialog.Open).toHaveBeenCalledTimes(1)
    const [dialogId, prompt] = env.Dialog.Open.mock.calls[0] as [string, any]
    expect(dialogId).toBe("install-plugin")
    expect(prompt).toEqual({
      title: "Autocompact",
      name: "opencode-autocompact",
      description: "Automatic compaction at a threshold",
      version: "0.2.0",
      source: SOURCE_SPEC,
      marketplace: "OpenPlugins (openplugins)",
      marketplaceInput: "openplugins-io/marketplace",
      capabilities: ["server-write"],
    })
    expect(env.Dialog.Close).toHaveBeenCalled()
    expect(env.controller.model.notice).toMatchObject({ tone: "success" })
    expect(env.controller.model.notice.text).toContain("installed ok")
    expect(env.controller.model.catalog.plugins[0].installed).toBe(true)
    expect(env.Toast.Success).toHaveBeenCalled()
  })

  it("does not install when the install dialog is cancelled", async () => {
    const env = setup({ confirm: false })
    await env.controller.load()
    await env.controller.actions.install(env.controller.model.catalog.plugins[0])
    const methods = env.Server.RpcAsync.mock.calls.map((call: any[]) => call[1])
    expect(methods).toEqual(["list"])
    expect(env.Dialog.Open).toHaveBeenCalledTimes(1)
    expect(env.Dialog.Close).toHaveBeenCalledTimes(1)
    expect(env.controller.model.notice).toBeUndefined()
  })

  it("waits for the install dialog and handles explicit dismiss and cancel", async () => {
    const env = setup({ autoResolveInstall: false })
    await env.controller.load()
    const target = env.controller.model.catalog.plugins[0]

    const first = env.controller.actions.install(target)
    await flush()
    expect(env.controller.model.busy).toBeUndefined()
    expect(env.Dialog.Open).toHaveBeenCalledTimes(1)
    expect(env.controller.actions.dismissInstall()).toBe(true)
    await first
    expect(env.Dialog.Close).not.toHaveBeenCalled()
    expect(env.Server.RpcAsync.mock.calls.some((call: any[]) => call[1] === "install")).toBe(false)
    expect(env.controller.model.notice).toBeUndefined()

    const second = env.controller.actions.install(target)
    await flush()
    expect(env.Dialog.Open).toHaveBeenCalledTimes(2)
    expect(env.controller.actions.cancelInstall()).toBe(true)
    await second
    expect(env.Dialog.Close).toHaveBeenCalledTimes(1)
    expect(env.Server.RpcAsync.mock.calls.some((call: any[]) => call[1] === "install")).toBe(false)
  })

  it("surfaces an error if the install dialog cannot open", async () => {
    const env = setup({ autoResolveInstall: false })
    env.Dialog.Open.mockImplementationOnce(() => {
      throw new Error("dialog unavailable")
    })
    await env.controller.load()
    await env.controller.actions.install(env.controller.model.catalog.plugins[0])
    expect(env.controller.model.notice).toMatchObject({ tone: "danger" })
    expect(env.controller.model.notice.text).toContain("dialog unavailable")
    expect(env.Toast.Error).toHaveBeenCalled()
    expect(env.Server.RpcAsync.mock.calls.some((call: any[]) => call[1] === "install")).toBe(false)
  })

  it("blocks duplicate installs while a command is running", async () => {
    const env = setup({ wait: vi.fn(async () => undefined) })
    let resolveInstall: ((value: any) => void) | undefined
    env.Server.RpcAsync.mockImplementation(async (_id: string, method: string) => {
      if (method === "list") return ok(catalog())
      if (method === "install") {
        return new Promise((resolve) => {
          resolveInstall = resolve
        })
      }
      throw new Error(`unexpected RPC ${method}`)
    })
    await env.controller.load()
    const target = env.controller.model.catalog.plugins[0]
    const first = env.controller.actions.install(target)
    await flush()
    expect(env.controller.model.busy).toBe(`install:${PLUGIN_ID}`)
    const second = env.controller.actions.install(target)
    await flush()
    expect(env.Dialog.Open).toHaveBeenCalledTimes(1)
    expect(
      env.Server.RpcAsync.mock.calls.filter((call: any[]) => call[1] === "install"),
    ).toHaveLength(1)
    resolveInstall?.(ok(command({ stdout: "done" })))
    await first
    await second
    expect(env.controller.model.busy).toBeUndefined()
  })

  it("shows failed command output without marking the plugin installed", async () => {
    const env = setup()
    env.Server.RpcAsync.mockImplementation(async (_id: string, method: string) => {
      if (method === "list") return ok(catalog())
      if (method === "install") {
        return ok(
          command({
            ok: false,
            exitCode: 1,
            stderr: "boom from cli",
            error: "exit 1",
          }),
        )
      }
      throw new Error(`unexpected RPC ${method}`)
    })
    await env.controller.load()
    await env.controller.actions.install(env.controller.model.catalog.plugins[0])
    expect(env.controller.model.notice).toMatchObject({ tone: "danger" })
    expect(env.controller.model.notice.text).toContain("boom from cli")
    expect(env.controller.model.catalog.plugins[0].installed).toBe(false)
    expect(env.Toast.Error).toHaveBeenCalled()
  })

  it("polls installed state after install until /api/config reflects it", async () => {
    let env: any
    const wait = vi.fn(async () => {
      if (env.state.installedSpecs.length === 0) {
        env.state.installedSpecs = [`${SOURCE_SPEC}#main`]
      }
    })
    env = setup({ wait, installedSpecs: [] })
    env.Server.RequestAsync.mockImplementation(async () => {
      const specs = [...env.state.installedSpecs]
      return {
        ok: true,
        status: 200,
        text: "",
        json: { data: [{ type: "document", info: { plugins: specs } }] },
      }
    })
    env.Server.RpcAsync.mockImplementation(async (_id: string, method: string) => {
      if (method === "list") {
        const spec = env.state.installedSpecs[0]
        return ok(
          catalog({
            plugins: [plugin(spec ? { installed: true, installedSpec: spec } : {})],
          }),
        )
      }
      if (method === "install") return ok(command({ stdout: "installed ok" }))
      throw new Error(`unexpected RPC ${method}`)
    })
    await env.controller.load()
    expect(env.controller.model.catalog.plugins[0].installed).toBe(false)
    await env.controller.actions.install(env.controller.model.catalog.plugins[0])
    expect(wait).toHaveBeenCalled()
    expect(env.controller.model.catalog.plugins[0].installed).toBe(true)
    expect(env.controller.model.notice).toMatchObject({ tone: "success" })
  })

  it("polls installed state after uninstall until /api/config reflects removal", async () => {
    let env: any
    const wait = vi.fn(async () => {
      env.state.installedSpecs = []
    })
    env = setup({ wait, installedSpecs: [`${SOURCE_SPEC}#main`] })
    env.Server.RequestAsync.mockImplementation(async () => {
      const specs = [...env.state.installedSpecs]
      return {
        ok: true,
        status: 200,
        text: "",
        json: { data: [{ type: "document", info: { plugins: specs } }] },
      }
    })
    env.Server.RpcAsync.mockImplementation(async (_id: string, method: string) => {
      if (method === "list") {
        const spec = env.state.installedSpecs[0]
        return ok(
          catalog({
            plugins: [
              plugin(spec ? { installed: true, installedSpec: spec } : {}),
            ],
          }),
        )
      }
      if (method === "uninstall") return ok(command({ stdout: "removed ok" }))
      throw new Error(`unexpected RPC ${method}`)
    })
    await env.controller.load()
    expect(env.controller.model.catalog.plugins[0].installed).toBe(true)
    await env.controller.actions.uninstall(env.controller.model.catalog.plugins[0])
    expect(wait).toHaveBeenCalled()
    expect(env.controller.model.catalog.plugins[0].installed).toBe(false)
    expect(env.controller.model.notice).toMatchObject({ tone: "success" })
  })

  it("warns to refresh if installed state never settles after a command", async () => {
    const wait = vi.fn(async () => undefined)
    const env = setup({ wait, installedSpecs: [] })
    env.Server.RpcAsync.mockImplementation(async (_id: string, method: string) => {
      if (method === "list") return ok(catalog())
      if (method === "install") return ok(command({ stdout: "installed ok" }))
      throw new Error(`unexpected RPC ${method}`)
    })
    await env.controller.load()
    await env.controller.actions.install(env.controller.model.catalog.plugins[0])
    expect(wait).toHaveBeenCalled()
    expect(env.controller.model.catalog.plugins[0].installed).toBe(false)
    expect(env.controller.model.notice.text).toMatch(/refresh/i)
    expect(env.controller.model.notice.text).toMatch(/still updating/i)
  })

  it("uninstalls with the matched installed spec from the installed list", async () => {
    const env = setup({
      installedSpecs: [`${SOURCE_SPEC}#main`],
      catalog: catalog({
        plugins: [plugin({ installed: true, installedSpec: undefined })],
      }),
    })
    let spec = `${SOURCE_SPEC}#main`
    env.Server.RpcAsync.mockImplementation(async (_id: string, method: string, input: any) => {
      if (method === "list") {
        return ok(catalog({ plugins: [plugin(spec ? { installed: true } : {})] }))
      }
      if (method === "uninstall") {
        expect(input).toEqual({
          marketplace: "openplugins",
          name: "opencode-autocompact",
          installedSpec: `${SOURCE_SPEC}#main`,
        })
        spec = ""
        env.state.installedSpecs = []
        return ok(command({ stdout: "removed ok" }))
      }
      throw new Error(`unexpected RPC ${method}`)
    })
    await env.controller.load()
    await env.controller.actions.uninstall(env.controller.model.catalog.plugins[0])
    expect(env.Dialog.ConfirmAsync).toHaveBeenCalledTimes(1)
    const confirm = env.Dialog.ConfirmAsync.mock.calls[0]?.[0] as any
    expect(confirm.body).toContain(`${SOURCE_SPEC}#main`)
    expect(confirm.destructive).toBe(true)
    expect(env.controller.model.notice).toMatchObject({ tone: "success" })
    expect(env.controller.model.notice.text).toContain("removed ok")
    expect(env.controller.model.catalog.plugins[0].installed).toBe(false)
  })

  it("rejects uninstall when no installed spec can be matched", async () => {
    const env = setup({
      catalog: catalog({
        plugins: [plugin({ installed: true, installedSpec: undefined })],
      }),
    })
    await env.controller.load()
    await env.controller.actions.uninstall(env.controller.model.catalog.plugins[0])
    expect(env.Dialog.ConfirmAsync).not.toHaveBeenCalled()
    expect(env.controller.model.notice).toMatchObject({ tone: "danger" })
    expect(env.controller.model.notice.text).toMatch(/installed plugin spec/i)
    expect(
      env.Server.RpcAsync.mock.calls.filter((call: any[]) => call[1] === "uninstall"),
    ).toHaveLength(0)
  })

  it("updates an installed plugin with its configured spec and refreshes", async () => {
    const env = setup({
      installedSpecs: [`${SOURCE_SPEC}#main`],
      catalog: catalog({ plugins: [plugin({ installed: true, installedSpec: undefined })] }),
    })
    env.Server.RpcAsync.mockImplementation(async (_id: string, method: string, input: any) => {
      if (method === "list") return ok(catalog({ plugins: [plugin({ installed: true })] }))
      if (method === "update") {
        expect(input).toEqual({
          marketplace: "openplugins",
          name: "opencode-autocompact",
          installedSpec: `${SOURCE_SPEC}#main`,
        })
        return ok(command({ stdout: "updated ok" }))
      }
      throw new Error(`unexpected RPC ${method}`)
    })
    await env.controller.load()
    await env.controller.actions.update(env.controller.model.catalog.plugins[0])
    expect(env.Dialog.ConfirmAsync).not.toHaveBeenCalled()
    expect(env.controller.model.notice).toMatchObject({ tone: "success" })
    expect(env.controller.model.notice.text).toContain("updated ok")
    expect(
      env.Server.RpcAsync.mock.calls.filter((call: any[]) => call[1] === "list"),
    ).toHaveLength(2)
  })

  it("rejects update when no installed spec can be matched", async () => {
    const env = setup({
      catalog: catalog({
        plugins: [plugin({ installed: true, installedSpec: undefined })],
      }),
    })
    await env.controller.load()
    await env.controller.actions.update(env.controller.model.catalog.plugins[0])
    expect(env.controller.model.notice).toMatchObject({ tone: "danger" })
    expect(env.controller.model.notice.text).toMatch(/installed plugin spec/i)
    expect(
      env.Server.RpcAsync.mock.calls.filter((call: any[]) => call[1] === "update"),
    ).toHaveLength(0)
  })

  it("adds a trimmed source, clears the editor, and shows RPC errors inline", async () => {
    const added = catalog({
      sources: [
        source(),
        source({
          id: "github:org/other",
          input: "org/other",
          displayName: "Other",
        }),
      ],
    })
    const env = setup({ sourceInput: "  org/other  " })
    env.Server.RpcAsync.mockImplementation(async (_id: string, method: string, input: any) => {
      if (method === "list") return ok(catalog())
      if (method === "add") {
        expect(input).toEqual({ source: "org/other", installed: [] })
        return ok(added)
      }
      throw new Error(`unexpected RPC ${method}`)
    })
    await env.controller.load()
    await env.controller.actions.addSource()
    expect(env.sourceEditor.Text()).toBe("")
    expect(env.controller.model.catalog.sources).toHaveLength(2)
    expect(env.controller.model.addError).toBeUndefined()
    expect(env.Toast.Success).toHaveBeenCalled()

    env.sourceEditor.SetText("openplugins-io/marketplace")
    env.Server.RpcAsync.mockImplementation(async (_id: string, method: string) => {
      if (method === "add") return fail("This marketplace is already added.")
      return ok(catalog())
    })
    await env.controller.actions.addSource()
    expect(env.controller.model.addError).toContain("already added")
    expect(env.sourceEditor.Text()).toBe("openplugins-io/marketplace")
    expect(env.controller.model.notice).toBeUndefined()
    expect(env.Toast.Error).toHaveBeenCalled()
  })

  it("shows an inline error for an empty source without calling RPC", async () => {
    const env = setup({ sourceInput: "   " })
    await env.controller.load()
    await env.controller.actions.addSource()
    expect(env.controller.model.addError).toMatch(/enter a marketplace source/i)
    expect(
      env.Server.RpcAsync.mock.calls.filter((call: any[]) => call[1] === "add"),
    ).toHaveLength(0)
  })

  it("confirms source removal, keeps installed plugins note, and clears selection", async () => {
    const env = setup()
    env.Server.RpcAsync.mockImplementation(async (_id: string, method: string, input: any) => {
      if (method === "list") return ok(catalog())
      if (method === "remove") {
        expect(input).toEqual({ sourceId: SOURCE_ID, installed: [] })
        return ok(catalog({ plugins: [], sources: [] }))
      }
      throw new Error(`unexpected RPC ${method}`)
    })
    await env.controller.load()
    env.controller.actions.selectPlugin(PLUGIN_ID)
    await env.controller.actions.removeSource(env.controller.model.catalog.sources[0])
    expect(env.Dialog.ConfirmAsync).toHaveBeenCalledTimes(1)
    const confirm = env.Dialog.ConfirmAsync.mock.calls[0]?.[0] as any
    expect(confirm.body).toMatch(/installed plugins/i)
    expect(confirm.body).toMatch(/remain installed/i)
    expect(confirm.destructive).toBe(true)
    expect(env.controller.model.catalog.sources).toEqual([])
    expect(env.controller.model.selectedId).toBeUndefined()
    expect(env.Toast.Success).toHaveBeenCalled()
  })

  it("refreshes all and single sources", async () => {
    const refreshed = catalog({
      sources: [source({ fetchedAt: "2026-12-19T10:09:00.000Z", pluginCount: 2 })],
    })
    const env = setup()
    env.Server.RpcAsync.mockImplementation(async (_id: string, method: string, input: any) => {
      if (method === "list") return ok(catalog())
      if (method === "refresh") {
        if (input.sourceId === null) {
          expect(input).toEqual({ sourceId: null, installed: [] })
        } else {
          expect(input).toEqual({ sourceId: SOURCE_ID, installed: [] })
        }
        return ok(refreshed)
      }
      throw new Error(`unexpected RPC ${method}`)
    })
    await env.controller.load()
    await env.controller.actions.refreshAll()
    expect(env.controller.model.catalog.sources[0].pluginCount).toBe(2)
    expect(env.Toast.Success).toHaveBeenCalled()
    await env.controller.actions.refreshSource(env.controller.model.catalog.sources[0])
    expect(
      env.Server.RpcAsync.mock.calls.filter((call: any[]) => call[1] === "refresh"),
    ).toHaveLength(2)
  })

  it("opens only safe http(s) external links and manual install pages", async () => {
    const env = setup({
      catalog: catalog({
        plugins: [
          plugin({
            manual: true,
            manualInstallUrl: "https://example.com/install",
          }),
        ],
      }),
    })
    await env.controller.load()
    const target = env.controller.model.catalog.plugins[0]
    env.controller.actions.openManual(target)
    expect(env.System.OpenExternal).toHaveBeenCalledWith("https://example.com/install")

    env.System.OpenExternal.mockClear()
    env.controller.actions.openManual({
      manualInstallUrl: "javascript:alert(1)",
    })
    expect(env.System.OpenExternal).not.toHaveBeenCalled()
    expect(env.controller.model.notice).toMatchObject({ tone: "danger" })

    env.controller.actions.openLink("javascript:alert(1)")
    expect(env.System.OpenExternal).not.toHaveBeenCalled()
    expect(env.controller.model.notice).toMatchObject({ tone: "danger" })

    env.controller.actions.openLink("https://github.com/openplugins-io/opencode-marketplace")
    expect(env.System.OpenExternal).toHaveBeenCalledWith(
      "https://github.com/openplugins-io/opencode-marketplace",
    )
  })
})
