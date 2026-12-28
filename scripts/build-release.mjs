import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { homedir } from "node:os";
import { copyRuntimeCore, verifyReleaseContents } from "./release-content.mjs";

const desktop = fileURLToPath(new URL("../", import.meta.url));
const coreRoot = fs.realpathSync(path.join(desktop, "node_modules/@npm-safe/core"));
assert.equal(coreRoot, fs.realpathSync(path.resolve(desktop, "../npm-store")), "Install the sibling core link");
const require = createRequire(import.meta.url), neu = require.resolve("@neutralinojs/neu");
const { archiveFolder, extract } = createRequire(neu)("zip-lib");
const { platform, arch, execPath, versions } = process;
const win = platform === "win32", mac = platform === "darwin", exe = win ? ".exe" : "";
const target = ({ win32: "windows", linux: "linux", darwin: "macos" })[platform] + "-" + arch;
const legacy = process.argv.includes("--legacy"), dev = process.argv.includes("--dev");
const node = "node" + exe, pnpm = process.env.npm_execpath;
assert(/^(?:windows|linux|macos)-(?:x64|arm64)$/.test(target));
assert.equal(Number(versions.node.split(".")[0]), 24, "Build releases with Node.js 24");
assert(pnpm && /pnpm/i.test(pnpm), "Run this builder using pnpm run build");
const json = file => JSON.parse(fs.readFileSync(path.join(desktop, file), "utf8"));
const config = json("neutralino.config.json"), { version } = json("package.json");
const manifest = JSON.parse(fs.readFileSync(path.join(coreRoot, "package.json"), "utf8"));
assert.equal(manifest.name, "@npm-safe/core");
assert.equal(version, manifest.version);
assert.equal(config.version, version);
assert(/^\d+\.\d+\.\d+$/.test(version));
const run = (bin, args, cwd = desktop, capture = false) => execFileSync(bin, args, {
  cwd, stdio: capture ? ["ignore", "pipe", "inherit"] : "inherit", encoding: "utf8",
  windowsHide: true, env: { ...process.env, NODE_OPTIONS: "", NODE_PATH: "" },
});
function revision(root) {
  const commit = run("git", ["rev-parse", "HEAD"], root, true).trim();
  assert(/^[a-f0-9]{40}$/.test(commit));
  return commit;
}
const sourceCommit = revision(desktop), coreCommit = revision(coreRoot);
const dist = path.join(desktop, "dist"), output = path.join(dist, legacy ? "release-legacy" : "release-wails");
fs.mkdirSync(output, { recursive: true });
const stage = fs.mkdtempSync(path.join(dist, ".stage-")), app = path.join(stage, "dist/npm-safe");
const bundle = mac && !legacy ? "npm-safe.app/Contents/MacOS" : "";
const dir = path.join(app, bundle), runtime = path.join(dir, "runtime");
const engine = "resources/extensions/core", binary = path.join(dir, "npm-safe" + exe);
const write = (file, data) => fs.writeFileSync(file, typeof data === "string" || Buffer.isBuffer(data)
  ? data : JSON.stringify(data, null, 2) + "\n");
const copy = (from, to) => fs.cpSync(from, to, { recursive: true, dereference: true });

async function license() {
  const base = path.dirname(execPath);
  for (const file of [process.env.NODE_LICENSE_FILE, path.join(base, "LICENSE"), path.resolve(base, "../LICENSE")]) {
    if (file && fs.statSync(file, { throwIfNoEntry: false })?.isFile()) {
      const text = fs.readFileSync(file, "utf8");
      if (text.includes("Node.js") && text.includes("Permission is hereby granted")) return text;
    }
  }
  const url = `https://raw.githubusercontent.com/nodejs/node/v${versions.node}/LICENSE`;
  const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
  const text = await response.text();
  assert(response.ok && text.includes("Node.js") && text.includes("Permission is hereby granted"));
  return text;
}

// Generate Windows resources in the private build tree, never next to the Go source.
function resources() {
  copy(path.join(desktop, "scripts/app.ico"), path.join(stage, "app.ico"));
  copy(path.join(desktop, "scripts/app.manifest"), path.join(stage, "app.manifest"));
  write(path.join(stage, "app.rc"), `3 ICON "app.ico"
1 24 "app.manifest"
1 VERSIONINFO
FILEVERSION ${version.replaceAll(".", ",")},0
PRODUCTVERSION ${version.replaceAll(".", ",")},0
BEGIN
  BLOCK "StringFileInfo" BEGIN BLOCK "040904b0" BEGIN
    VALUE "FileDescription", "npm-safe"
    VALUE "ProductName", "npm-safe"
    VALUE "ProductVersion", "${version}"
    VALUE "FileVersion", "${version}"
  END END
END\n`);
  run("windres", ["-i", "app.rc", "-O", "coff", "-o", "app_windows.syso"], stage);
}

function buildWails() {
  for (const file of fs.readdirSync(desktop).filter(f => /\.go$|^go\.(mod|sum)$/.test(f))) {
    copy(path.join(desktop, file), path.join(stage, file));
  }
  copy(path.join(desktop, "resources"), path.join(stage, "resources"));
  if (win && arch === "x64") resources();
  const flags = ["-mod=readonly", "-tags", "desktop,production" + (platform === "linux" ? ",webkit2_41" : "")];
  const releases = process.env.NPM_SAFE_RELEASE_REPOSITORY;
  if (releases) assert(/^[a-z0-9][a-z0-9-]*\/[a-z0-9_][a-z0-9_.-]*$/i.test(releases));
  let ld = "-s -w" + (win ? " -H windowsgui" : "") + (dev ? "" : " -X main.version=" + version);
  // The Wails CLI normally links this framework for macOS file dialogs.
  if (mac) ld += ' -extldflags "-framework UniformTypeIdentifiers"';
  if (releases && !dev) ld += ` -X main.releases=https://github.com/${releases}/releases/latest`;
  run("go", ["build", ...flags, "-trimpath", "-buildvcs=false", "-ldflags", ld, "-o", binary, "."], stage);
  if (bundle) {
    copy(path.join(desktop, "scripts/app.icns"), path.resolve(dir, "../Resources/app.icns"));
    write(path.resolve(dir, "../Info.plist"), `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleName</key><string>npm-safe</string><key>CFBundleExecutable</key><string>npm-safe</string>
<key>CFBundleIconFile</key><string>app.icns</string>
<key>CFBundleIdentifier</key><string>org.npmsafe.desktop</string><key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>${version}</string><key>CFBundleVersion</key><string>${version}</string>
<key>NSHighResolutionCapable</key><true/></dict></plist>`);
  }
  if (dev) return;
  const modules = run("go", ["list", ...flags, "-deps", "-f",
    "{{if and .Module (not .Module.Main)}}{{.Module.Path}}|{{.Module.Dir}}{{end}}", "."], desktop, true);
  const licenses = path.join(runtime, "licenses");
  copy(path.join(run("go", ["env", "GOROOT"], desktop, true).trim(), "LICENSE"), path.join(licenses, "go.txt"));
  for (const entry of new Set(modules.trim().split(/\r?\n/).filter(Boolean))) {
    const [module, folder] = entry.split("|");
    for (const file of fs.readdirSync(folder).filter(f => /^(licen[cs]e|notice|copying)/i.test(f))) {
      copy(path.join(folder, file), path.join(licenses, module.replaceAll("/", "-") + "-" + file));
    }
  }
}

function buildLegacy() {
  const os = { win32: "win", darwin: "mac", linux: "linux" }[platform];
  const name = "neutralino-" + os + "_" + arch + exe;
  copy(path.join(desktop, "bin", name), path.join(stage, "bin", name));
  copy(path.join(desktop, "resources"), path.join(stage, "resources"));
  config.extensions = [{ id: "js.npmsafe.core", command: `"\${NL_PATH}/runtime/${node}" "\${NL_PATH}/${engine}/main.mjs"` }];
  Object.assign(config.cli, { extensionsPath: "/resources/extensions/", distributionPath: "/dist/",
    resourcesExclude: "(?:^|[\\\\/])(?:extensions(?:[\\\\/]|$)|neutralino\\.d\\.ts$)" });
  write(path.join(stage, "neutralino.config.json"), config);
  run(execPath, [neu, "build"], stage);
  const file = path.join(app, "resources.neu");
  const packed = createRequire(neu)("@electron/asar").extractFile(file, "neutralino.config.json");
  assert.deepEqual(JSON.parse(packed.toString()).extensions, config.extensions);
  copy(file, path.join(output, `resources-${target}.neu`));
}

function deploy() {
  const core = path.join(runtime, "core"), deployed = path.join(stage, "deployed-core");
  run(execPath, [pnpm, "--config.node-linker=hoisted", "--config.inject-workspace-packages=true",
    "--filter", "@npm-safe/core", "deploy", "--prod", "--frozen-lockfile", "--offline", "--ignore-scripts", deployed], coreRoot);
  copyRuntimeCore(deployed, core);
  const sqlite = "node_modules/better-sqlite3/build/Release/better_sqlite3.node";
  copy(path.join(coreRoot, sqlite), path.join(core, sqlite));
  copy(path.join(coreRoot, "LICENSE"), path.join(core, "LICENSE"));
}

try {
  fs.mkdirSync(runtime, { recursive: true });
  if (legacy) buildLegacy();
  else buildWails();
  const ext = legacy ? path.join(app, engine) : runtime;
  const src = fs.readFileSync(path.join(desktop, engine, "engine.mjs"), "utf8");
  const core = dev ? pathToFileURL(path.join(coreRoot, "dist/index.js")).href
    : legacy ? "../../../runtime/core/dist/index.js" : "./core/dist/index.js";
  assert.equal(src.split('from "@npm-safe/core"').length, 2);
  write(path.join(ext, "engine.mjs"), src.replace('from "@npm-safe/core"', () => "from " + JSON.stringify(core)));
  for (const file of ["source-review.mjs", "workflows.mjs"]) copy(path.join(desktop, engine, file), path.join(ext, file));
  copy(execPath, path.join(runtime, node));
  if (!win) fs.chmodSync(path.join(runtime, node), 0o755);
  if (dev) run(binary, [], dir);
  else {
    deploy();
    write(path.join(runtime, "NODE-LICENSE.txt"), await license());
    const info = { version, platform, arch, shell: legacy ? "neutralino" : "wails", node: versions.node,
      sourceCommit, coreCommit, requiresFullDownload: true };
    write(path.join(app, "release-info.json"), info);
    write(path.join(app, "README.txt"), `npm-safe ${version} (${target})\n\nExtract the complete ZIP. Open ${bundle ? "npm-safe.app" : "the npm-safe executable"}.\n` +
      "Node.js and the core engine are included. Keep the runtime directory with the application.\n" +
      "Use the OS webview (WebView2 / WebKit / WebKitGTK). To upgrade, download and extract a new full ZIP.\n");
    const zip = path.join(stage, `npm-safe-${target}.zip`);
    await archiveFolder(app, zip, { followSymlinks: true });
    const unpacked = path.join(stage, "extracted app with spaces");
    await extract(zip, unpacked);
    const home = homedir();
    const roots = [desktop, coreRoot, stage];
    if (path.dirname(home) !== path.parse(home).root) roots.push(home);
    verifyReleaseContents(unpacked, roots);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(unpacked, "release-info.json"), "utf8")), info);
    const check = path.join(unpacked, bundle, "runtime");
    const entry = legacy ? path.join(unpacked, engine, "main.mjs") : path.join(check, "engine.mjs");
    run(path.join(check, node), ["--check", entry], check);
    run(path.join(check, node), ["--input-type=module", "-e", `
      import assert from "node:assert/strict";
      import { DatabaseManager, NpmSafeEngine } from "./core/dist/index.js";
      assert.equal(typeof NpmSafeEngine, "function");
      assert.equal(typeof WebSocket, "function");
      const db = new DatabaseManager(":memory:");
      try { assert.equal(db.getDb().prepare("SELECT 41 + 1").pluck().get(), 42); }
      finally { db.close(); }`], check);
    const verifiedZip = path.join(output, path.basename(zip));
    copy(zip, verifiedZip);
    write(path.join(output, `release-info-${target}.json`), info);
    if (target === "windows-x64") {
      copy(verifiedZip, path.join(output, "npm-safe-release.zip"));
      if (legacy) copy(path.join(app, "resources.neu"), path.join(output, "resources.neu"));
    }
    console.log("Verified extracted release", verifiedZip);
  }
} finally {
  assert.equal(path.dirname(fs.realpathSync(stage)), fs.realpathSync(dist));
  assert(path.basename(stage).startsWith(".stage-"));
  fs.rmSync(stage, { recursive: true, force: true });
}
