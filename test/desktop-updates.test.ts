import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import vm from "node:vm";

const source = readFileSync(new URL("../resources/js/main.js", import.meta.url), "utf8")
  .split("void startApp().catch(")[0];

async function update(manifest: Record<string, unknown>, choice = "YES") {
  const calls: string[] = [];
  const context = vm.createContext({
    NL_APPVERSION: "1.1.0",
    Neutralino: {
      updater: {
        checkForUpdates: async (url: string) => {
          assert.strictEqual(url, "https://github.com/nisconder/npm-safe-desktop/releases/latest/download/update_manifest_v2.json");
          return manifest;
        },
        install: async () => { calls.push("install-resources"); },
      },
      os: {
        showMessageBox: async () => { calls.push("prompt"); return choice; },
        open: async (url: string) => { calls.push(url); },
      },
      app: { restartProcess: async () => { calls.push("restart"); } },
    },
  });
  vm.runInContext(source, context);
  await vm.runInContext("checkForUpdates()", context);
  return calls;
}

describe("desktop complete-package updates", () => {
  it("ignores older, unchanged and malformed versions before prompting", async () => {
    for (const version of ["1.0.99", "1.1.0", "01.1.0", "1.2.0-beta", "1.2", "1.2.3\n", 123, ["2.0.0"]]) {
      assert.deepStrictEqual(await update({ version }), []);
    }
  });

  it("compares numeric components with the same limits as the native updater", async () => {
    assert.deepStrictEqual(await update({ version: "1.10.0" }, "NO"), ["prompt"]);
    assert.deepStrictEqual(await update({ version: "100000000.0.0" }), []);
  });

  it("opens the complete download without replacing only resources", async () => {
    const calls = await update({ version: "1.1.1", data: { requiresFullDownload: true } });
    assert.deepStrictEqual(calls, ["prompt", "https://github.com/nisconder/npm-safe-desktop/releases/latest"]);
  });

  it("does not download anything when the user declines", async () => {
    assert.deepStrictEqual(await update({ version: "1.1.1", data: { requiresFullDownload: true } }, "NO"), ["prompt"]);
  });

  it("retains resource-only updates for manifests that explicitly allow them", async () => {
    assert.deepStrictEqual(await update({ version: "1.1.1" }), ["prompt", "install-resources", "restart"]);
  });
});
