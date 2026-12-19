# OpenPlugins Marketplace

A dynamic, federated plugin marketplace for [OpenCode](https://opencode.ai) Desktop. Add any marketplace source, browse and search its plugins in one place, and install, update, or uninstall them through the official OpenCode CLI.

Marketplaces are plain JSON manifests served from GitHub repositories, HTTPS URLs, or local folders. There is no hosted registry, account, or central submission queue.

## Install

Requires OpenCode Desktop 2.6.4+ (plugin contract 1.22) and the OpenCode CLI. If `opencode` is not on your `PATH`, the plugin discovers the CLI bundled with OpenCode Desktop. You can also point at a specific binary with `OPENPLUGINS_OPENCODE_BIN`.

```sh
opencode plugin add github:openplugins-io/opencode-marketplace
```

Then open **Settings → Marketplace**, or run `/marketplace` in the composer.

## Features

- **Federated sources** — add GitHub shorthand (`owner/repo`), a direct HTTPS URL to a `marketplace.json`, or a local directory.
- **First-party source seeded** — `openplugins-io/marketplace` is added on first open and can be refreshed or removed like any other source.
- **Browse and search** — filter all added marketplaces together by text or marketplace, and view plugin details, metadata, and repository/homepage links.
- **Install lifecycle** — install, update, and uninstall through `opencode plugin add|update|remove`. Installs and uninstalls require confirmation; install confirmation shows the exact source and warns that plugins run with your user privileges.
- **Plugin configuration** — plugins can declare configuration fields in the marketplace manifest. After install the Marketplace prompts for them, keeps a Configure button on installed plugin details, sends values only to the installed plugin's local configuration RPC, and masks secret inputs. Uninstall asks the plugin to clear saved settings first (warning without blocking if cleanup fails).
- **Installed-state detection** — reads the effective OpenCode config through the server and matches installed specs by base package/ref, including string and object-form plugin entries.
- **Manual entries** — plugins without a CLI-installable source can link to an HTTPS installation page instead.
- **Caching and errors** — catalogs are cached per source, refreshed when stale or on demand, and source errors keep the last good cache visible.
- **Safe links** — external links only open `http(s)` URLs, and manifest text is rendered as plain text.

## Sources

A source can be entered in three forms:

| Form | Example | Location read |
| --- | --- | --- |
| GitHub shorthand | `owner/repo` | Raw `.opencode-marketplace/marketplace.json` on `HEAD`, `main`, then `master` |
| HTTPS URL | `https://example.com/marketplace.json` | The URL directly |
| Local directory | `~/src/my-marketplace` or `/path/to/marketplace` | `<directory>/.opencode-marketplace/marketplace.json` |

Adding a source only fetches and validates JSON; it never executes code. Removing a source clears its cache and hides its plugins from Browse, but leaves already-installed plugins installed and active.

## Marketplace manifest

A marketplace lives in a repository (or directory) with a manifest at `.opencode-marketplace/marketplace.json`:

```json
{
  "schemaVersion": 1,
  "name": "my-marketplace",
  "displayName": "My Marketplace",
  "owner": { "name": "my-org" },
  "plugins": [
    {
      "name": "my-plugin",
      "displayName": "My Plugin",
      "description": "What the plugin does.",
      "source": "github:my-org/my-plugin",
      "tags": ["example"],
      "capabilities": ["network"]
    }
  ]
}
```

Each plugin entry must set exactly one of:

- `source` — a spec passed verbatim to `opencode plugin add` (an npm-compatible spec or Git spec such as `github:owner/repo`); or
- `manualInstallUrl` — an HTTPS URL for plugins that cannot yet be installed with the CLI.

Optional `capabilities` (unique capability ids such as `server-write`, `network`, `server-rpc`) populate the pre-install confirmation dialog; OpenCode still verifies the installed package's `plugin.toml` before enabling it.

Optional `configuration` declares fields the Marketplace prompts for after install and keeps editable with a **Configure** action on the plugin detail page:

```json
"configuration": {
  "fields": [
    {
      "name": "EXAMPLE_API_KEY",
      "label": "API key",
      "description": "Create a key in your account settings.",
      "type": "secret",
      "required": true
    }
  ]
}
```

- `fields` has 1–20 entries with unique `name` matching `^[A-Za-z][A-Za-z0-9_]*$` (max 64 characters), non-empty `label` (max 80), optional `description` (max 280), `type` `"secret"` or `"text"`, and optional `required` boolean (default `false`).
- The Marketplace reads field metadata from the current marketplace manifest (the added marketplace source is trusted for labels/descriptions, like other catalog copy). The configure dialog shows the plugin's marketplace and source, masks `secret` fields, never returns saved secrets for display, and clears its inputs when closed.
- Installing does not send values anywhere. When the user saves, values go only to the local plugin RPC; an empty string clears a stored field, and secret values are never placed in notices or cached metadata.

Manifest limits: 1 MiB, 500 plugin entries, and a 10 second fetch timeout. Invalid entries are skipped with a warning. Marketplace names must be unique across added sources.

Authoring documentation, the JSON Schema (draft 2020-12), and the first-party manifest live in [`openplugins-io/marketplace`](https://github.com/openplugins-io/marketplace):

- Manifest: <https://github.com/openplugins-io/marketplace/blob/main/.opencode-marketplace/marketplace.json>
- Schema: <https://github.com/openplugins-io/marketplace/blob/main/.opencode-marketplace/schema.json>

## Plugin configuration

A plugin that declares `configuration` must register an OpenCode server RPC whose id is its marketplace entry `name` and implement three methods. The Marketplace GUI calls them through `Server.RpcAsync(entryName, method, input)`.

`status` — input `{}`; returns:

```json
{
  "configured": true,
  "editable": true,
  "saved": ["EXAMPLE_API_KEY"],
  "values": {},
  "missing": [],
  "note": ""
}
```

- `configured`: required settings are satisfied (stored or inherited from the environment).
- `editable`: `false` when external configuration owns the plugin; the dialog shows `note` and hides editing/save.
- `saved`: names of fields with stored values. Never include values.
- `values`: only non-secret stored values, used to prefill text inputs. Omit secrets.
- `missing`: required field names not currently satisfied.
- `note`: optional readable context.

`configure` — input `{ "values": { "FIELD_NAME": "value" } }`:

- Non-empty values set/replace stored fields; empty strings remove them; omitted fields keep their saved value.
- Validate keys and values, compute the final effective status (including environment fallback), and reject with an RPC error if required fields would be unsatisfied — without partially saving.
- Persist and apply the change (for MCP plugins, e.g. `ctx.mcp.reload()`), then return the updated `status`. Never return or log secret values.

`clear` — input `{}`; removes the plugin's stored configuration values (leaving environment/external config untouched), applies the change, and returns `status`. It is idempotent and must not fail just because required fields are now unset. The Marketplace calls it before uninstalling a configured plugin; if it fails, uninstall continues with a visible warning.

The JSON Schemas for these methods use a declared `failed` error `{ "message": string }`; the Marketplace displays the returned message. The server never edits `opencode.json(c)` for configuration.

## How it works

- **Server half** (`src/`): fetches and validates manifests, caches them in plugin storage, manages sources, discovers the OpenCode CLI, and runs `opencode plugin` commands with `execFile` and argument arrays (no shell).
- **Desktop GUI half** (`gui/`, contract 1.22, `server-rpc` capability): requests config data and calls server RPC methods through the host services. It performs no direct network, filesystem, or process work.

The server never edits `opencode.json(c)` directly. All configuration changes go through the official CLI so OpenCode controls resolution, locks, and reload behaviour.

### CLI discovery

The server resolves the OpenCode CLI in this order:

1. `OPENPLUGINS_OPENCODE_BIN` (explicit path override)
2. `opencode` on `PATH`
3. OpenCode Desktop's bundled CLI (macOS Application Support/application bundle, Windows and Linux equivalents)

If none is found, install/update/uninstall commands fail with an actionable error without changing config.

## Security

- Adding a marketplace is metadata-only: it fetches JSON and validates it against the manifest rules. Configuration field labels/descriptions come from the trusted marketplace source like other catalog copy; the dialog shows the plugin source and never sends values to the manifest source.
- No plugin runs until you confirm installation, and the confirmation shows the exact source passed to `opencode plugin add`.
- Plugins execute with your user privileges and can read, modify, or delete files and access the network. Only install plugins you trust.
- Configuration RPC calls always target the installed plugin entry's own `name`; the manifest has no field for redirecting them to another RPC id. Secret values stay in the plugin's storage, are masked in the dialog, and are never returned by `status` or written into config files by the Marketplace.
- External links are validated as `http(s)` URLs before opening in the system browser.
- Manifest strings are rendered as plain text, never HTML.

## Development

```sh
npm install
npm run check
```

`npm run check` runs both TypeScript checks (server and GUI) and the Vitest suite. The GUI plugin manifest is at `gui/plugin.toml`.

## License

MIT
