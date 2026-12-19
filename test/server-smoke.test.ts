import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("@opencode/plugin", () => ({
  Plugin: {
    define: (plugin: any) => plugin,
  },
}))

import marketplacePlugin from "../src/index"

const manifest = {
  schemaVersion: 1,
  name: "openplugins",
  displayName: "OpenPlugins",
  owner: { name: "openplugins-io" },
  plugins: [
    {
      name: "opencode-autocompact",
      displayName: "Autocompact",
      source: "github:openplugins-io/opencode-autocompact",
      capabilities: ["server-write"],
      configuration: {
        fields: [{ name: "API_KEY", label: "API Key", type: "secret", required: true }],
      },
    },
    {
      name: "manual",
      displayName: "Manual Plugin",
      manualInstallUrl: "https://example.com/manual",
    },
  ],
}

afterEach(() => {
  vi.unstubAllGlobals()
})

function setup() {
  const data = new Map<string, any>()
  const storage = {
    get: vi.fn(async (key: string) => data.get(key)),
    set: vi.fn(async (key: string, value: any) => {
      data.set(key, value)
    }),
    remove: vi.fn(async (key: string) => {
      data.delete(key)
    }),
    scan: vi.fn(async () => ({ entries: [] })),
  }
  let registered: any
  const register = vi.fn(async (definition: any, handlers: any) => {
    registered = { definition, handlers }
    return { id: definition.id, methods: Object.keys(handlers) }
  })
  const fetchMock = vi.fn(async (..._args: any[]) => new Response(JSON.stringify(manifest), { status: 200 }))
  vi.stubGlobal("fetch", fetchMock)
  return {
    ctx: { storage, rpc: { register } },
    data,
    storage,
    register,
    fetchMock,
    getRegistered: () => registered,
  }
}

function rpcContext() {
  return {
    signal: new AbortController().signal,
    error: vi.fn((code: string, message: string, data?: any) => ({
      __rpcError: true,
      code,
      message,
      data,
    })),
  }
}

describe("marketplace server plugin smoke", () => {
  it("registers the marketplace RPC, seeds the default source, and lists cached plugins", async () => {
    const env = setup()
    expect(marketplacePlugin.id).toBe("openplugins-marketplace")
    await marketplacePlugin.setup(env.ctx as any)
    expect(env.register).toHaveBeenCalledTimes(1)
    const registered = env.getRegistered()
    expect(registered.definition.id).toBe("openplugins-marketplace")
    expect(Object.keys(registered.handlers).sort()).toEqual([
      "add",
      "install",
      "list",
      "refresh",
      "remove",
      "uninstall",
      "update",
    ])
    expect(registered.definition.methods.update.input.required).toContain("installedSpec")
    expect(registered.definition.methods.update.input.required).toContain("marketplace")
    expect(
      registered.definition.methods.list.output.properties.plugins.items.properties.capabilities,
    ).toEqual({ type: "array", items: { type: "string" } })
    expect(
      registered.definition.methods.list.output.properties.plugins.items.properties.configuration,
    ).toBeTruthy()

    const context = rpcContext()
    const installed = ["github:openplugins-io/opencode-autocompact#main"]
    const catalog = await registered.handlers.list({ installed }, context)
    expect(context.error).not.toHaveBeenCalled()
    expect(catalog.plugins).toHaveLength(2)
    expect(catalog.plugins[0]).toMatchObject({
      id: "opencode-autocompact@openplugins",
      installed: true,
      installedSpec: installed[0],
      capabilities: ["server-write"],
      configuration: {
        fields: [{ name: "API_KEY", label: "API Key", type: "secret", required: true }],
      },
    })
    expect(catalog.plugins[1]).toMatchObject({
      id: "manual@openplugins",
      manual: true,
      installed: false,
    })
    expect(catalog.sources).toEqual([
      expect.objectContaining({
        id: "github:openplugins-io/marketplace",
        pluginCount: 2,
      }),
    ])
    expect(env.fetchMock).toHaveBeenCalledTimes(1)
    expect(String(env.fetchMock.mock.calls[0]?.[0])).toBe(
      "https://raw.githubusercontent.com/openplugins-io/marketplace/HEAD/.opencode-marketplace/marketplace.json",
    )
    expect(env.data.has("sources")).toBe(true)
    expect(env.data.has("seeded")).toBe(true)

    const refreshed = await registered.handlers.refresh(
      { sourceId: null, installed: [] },
      context,
    )
    expect(context.error).not.toHaveBeenCalled()
    expect(refreshed.plugins).toHaveLength(2)
    expect(env.fetchMock).toHaveBeenCalledTimes(2)
  })

  it("returns structured RPC errors for invalid operations", async () => {
    const env = setup()
    await marketplacePlugin.setup(env.ctx as any)
    const registered = env.getRegistered()
    const context = rpcContext()
    await registered.handlers.list({ installed: [] }, context)
    const result = await registered.handlers.update(
      { marketplace: "openplugins", name: "manual", installedSpec: "whatever" },
      context,
    )
    expect(result).toMatchObject({ __rpcError: true, code: "failed" })
    expect(context.error).toHaveBeenCalledWith(
      "failed",
      expect.stringMatching(/manual/i),
      { message: expect.stringMatching(/manual/i) },
    )
  })
})
