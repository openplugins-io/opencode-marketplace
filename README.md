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

Manifest limits: 1 MiB, 500 plugin entries, and a 10 second fetch timeout. Invalid entries are skipped with a warning. Marketplace names must be unique across added sources.

Authoring documentation, the JSON Schema (draft 2020-12), and the first-party manifest live in [`openplugins-io/marketplace`](https://github.com/openplugins-io/marketplace):

- Manifest: <https://github.com/openplugins-io/marketplace/blob/main/.opencode-marketplace/marketplace.json>
- Schema: <https://github.com/openplugins-io/marketplace/blob/main/.opencode-marketplace/schema.json>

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

- Adding a marketplace is metadata-only: it fetches JSON and validates it against the manifest rules.
- No plugin runs until you confirm installation, and the confirmation shows the exact source passed to `opencode plugin add`.
- Plugins execute with your user privileges and can read, modify, or delete files and access the network. Only install plugins you trust.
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
