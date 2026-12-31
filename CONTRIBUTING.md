# Contributing to npm-safe Desktop

The Wails host embeds the local HTML, CSS and JavaScript. Its single `Engine.Call` binding forwards requests to a child process using JSON-RPC on standard input and output. Both frontends share the named operations in `resources/extensions/core/engine.mjs` and `workflows.mjs`. The CI reader stays in the webview and has no file or upload RPC. The legacy Neutralino host uses its extension transport. Both builds share the CLI database.

## Development and packaging

Place the `npm-store` core checkout beside `npm-safe-desktop`. Use Node.js 24, pnpm 10.34.5 and Go 1.26 or later. Windows builds need `windres` on PATH. Linux builds need GTK 3 and WebKitGTK 4.1 development packages. On macOS, install the Xcode Command Line Tools with an SDK that includes the UniformTypeIdentifiers framework.

Run these commands in `npm-safe-desktop`. Building core before installing desktop dependencies lets pnpm link the local CLI.

```sh
pnpm --dir ../npm-store install --frozen-lockfile
pnpm --dir ../npm-store run build
pnpm install --frozen-lockfile
pnpm run lint
pnpm test
pnpm run build
```

`pnpm run lint` can also run before installation. It checks local script, stylesheet, icon and image paths in `resources/index.html` against the literal file list for `assets embed.FS` in `main.go` and checks that each listed file exists. It skips CSS URLs and resources loaded by JavaScript.

Use `pnpm run run` to open a development window. `pnpm test` covers the UI, engine bridge and version alignment. The `link:../npm-store` dependency uses the local engine. Both package versions must agree with `neutralino.config.json`. Desktop resources, host code and tests live here.

The builder stages the Wails host and locked dependencies under `dist`, then extracts the ZIP and checks the bundled engine and an in-memory SQLite query. The ZIP is in `dist/release-wails/`. For an offline build, populate the pnpm and Go caches first and set `NODE_LICENSE_FILE` to the license for the same Node.js version.

Use `pnpm run run:legacy` or `pnpm run build:legacy` for the Neutralino compatibility path. These commands run `neu update`. Legacy ZIPs go to `dist/release-legacy/`.

If the window fails to open, check the system webview and extract the entire archive again. If registry queries time out, check the saved proxy setting and restart the application. Avoid sharing logs containing private package names or settings.

## Coordinating releases

- `core-revision.txt` pins the core commit used by CI. Local builds use the adjacent working tree. Each `release-info-*.json` records the desktop and core commits. Build releases from clean checkouts.
- Commit core changes first and update the full pin here when the desktop needs them. Hosted CI must be able to fetch that revision from `nisconder/npm-safe`.
- The Wails release workflow sets `NPM_SAFE_RELEASE_REPOSITORY` to the desktop repository's `owner/repo` for updates. Local builds default to the original release channel. Existing clients still check the original page, so preserve a download entry there or direct users to a complete ZIP.
- The desktop was extracted from a local snapshot of `nisconder/npm-safe`. Use `core-revision.txt` for the public core commit. Its sources include `packages/desktop`, `packages/core/test/desktop-*.test.ts` and the desktop release workflow.
