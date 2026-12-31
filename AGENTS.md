# npm-safe Desktop

- Check [CONTRIBUTING.md](CONTRIBUTING.md) or [参与开发](CONTRIBUTING_zh.md) first. Use Node 24 and the pnpm version from `package.json`. Local builds use the adjacent `../npm-store` checkout. CI uses the commit in `core-revision.txt`. Verify both versions before changing the engine contract.
- Keep the webview local. Add static UI assets to the `assets embed.FS` directives in `main.go`, then run `pnpm run lint`. The native icon has its own embed target. Keep Neutralino compatibility files separate unless the Wails page references them.
- Keep Wails operations behind `Engine.Call` and the named engine handlers. Preserve the legacy Neutralino transport. Test changes to request or response shapes on both paths with mock data. Keep user settings and private package names out of fixtures and logs.
- Run `pnpm test` with the matching core prepared. Report any narrower checks separately. Legacy run and build scripts invoke `neu update`. The release workflow can publish on tags or manual dispatch, so use local checks for ordinary development.
