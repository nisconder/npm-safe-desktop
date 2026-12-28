import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { NpmSafeEngine, DatabaseManager, CacheManager, parseRegistrySpec } from "@npm-safe/core";
import { desktopWorkflows } from "./workflows.mjs";
import { desktopLlmStatus, reviewDesktopPackageSource } from "./source-review.mjs";

const home = path.join(os.homedir(), ".npm-safe");
const dbPath = path.join(home, "npm-safe.db");
const history = path.join(home, "history.json");
fs.mkdirSync(home, { recursive: true });

async function proxy() {
  const db = new DatabaseManager(dbPath);
  try { return (await new CacheManager(db).getSetting("proxy")) ?? undefined; }
  finally { db.close(); }
}
const engine = new NpmSafeEngine({ dbPath, proxy: await proxy().catch(() => undefined) });

function log(message) {
  try { fs.appendFileSync(path.join(os.tmpdir(), "npmsafe-extension.log"), "[js.npmsafe.core] " + message + "\n"); }
  catch { /* Diagnostic logging must not change a result. */ }
}

const record = ({ packageName, version, level, score, timestamp, origin }) => engine.recordHistoryEntry({
  packageName, version, origin, level: level ?? "unknown", score: typeof score === "number" ? score : 0,
  timestamp: timestamp ?? new Date().toISOString(),
});

async function migrate() {
  if (!fs.existsSync(history) || (await engine.getCheckHistory(1)).length) return;
  const legacy = JSON.parse(fs.readFileSync(history, "utf8"));
  if (!Array.isArray(legacy)) return;
  for (const entry of legacy) if (entry?.packageName) await record({ ...entry, origin: undefined });
  fs.rmSync(history, { force: true });
}

// Both transports forward error.message verbatim. Keep registry and storage
// diagnostics private, and only report completion after an explicit success.
async function refresh(run, message) {
  try {
    if (await run() === true) return;
  } catch { /* Use the same public error as a false SDK result. */ }
  throw new Error(message);
}

// Only named desktop operations cross either transport. Never expose getLlmConfig or generic dispatch.
const workflows = desktopWorkflows(engine, parseRegistrySpec);
const methods = {
  ...workflows.methods,
  async assessInstallRisk(d) {
    const result = await engine.assessInstallRisk(d.input, d.profile ?? "web", d.targetKind ?? "auto");
    return result.sourceKind === "npm" ? { ...result, registryScope: engine.registryScope } : result;
  },
  async reviewPackageSource(d) {
    await ensureHistory();
    return reviewDesktopPackageSource(engine, d, log);
  },
  async checkPackage({ name }) {
    const result = await engine.checkPackage(name);
    if (result.exists && result.security) {
      await ensureHistory();
      await engine.recordCheckHistory(result);
    }
    return result;
  },
  searchPackages: ({ query, size }) => engine.searchPackages(query, size ?? 20),
  getWatchlist: () => engine.getWatchlist(),
  async addToWatchlist({ name }) {
    if (!(await engine.checkPackage(name)).exists) throw new Error("Package not found: " + name);
    await engine.addToWatchlist(name);
  },
  removeFromWatchlist: d => engine.removeFromWatchlist(d.name),
  refreshPackage: ({ name }) => refresh(() => engine.refreshPackage(name), "包刷新失败，请稍后重试。"),
  refreshAll: () => refresh(() => engine.refreshAll(), "未能完成全部刷新，部分包可能仍显示旧数据，请稍后重试。"),
  getSetting: d => engine.getSetting(d.key),
  setSetting: d => engine.setSetting(d.key, d.value),
  async getHistory() {
    await ensureHistory();
    return engine.getCheckHistory();
  },
  async addHistory(data) {
    await ensureHistory();
    return record(data);
  },
  async clearHistory() {
    await migration;
    await engine.clearCheckHistory();
    fs.rmSync(history, { force: true });
  },
  listRules: () => engine.listRules(),
  setRuleEnabled: d => engine.setRuleEnabled(d.ruleId, d.enabled),
  setRuleSeverity: d => engine.setRuleSeverity(d.ruleId, d.severity),
  setRuleOptions: d => engine.setRuleOptions(d.ruleId, d.options),
  loadRulePlugins: d => engine.loadRulePlugins(d.dir),
  getLlmStatus: () => desktopLlmStatus(engine),
  setLlmConfig: d => { engine.setLlmConfig(d); },
  testLlmConnection: () => engine.testLlmConnection(),
};
let migration;
function ensureHistory() { return migration ??= migrate().catch(() => log("History migration failed")); }
export const supported = name => typeof name === "string" && Object.hasOwn(methods, name);
export const close = () => { workflows.close(); engine.close(); };
export async function invoke(method, data) {
  if (!supported(method) || !data || typeof data !== "object" || Array.isArray(data)) throw new Error("Invalid engine request");
  return (await methods[method](data)) ?? null;
}

if (process.argv[2] === "--pipe") {
  // Only the protocol writes to stdout. Redirect plugin diagnostics away from JSON-RPC.
  const write = process.stdout.write.bind(process.stdout);
  console.log = console.info = console.debug = console.error;
  const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
  input.on("line", async line => {
    let id;
    try {
      const request = JSON.parse(line);
      if (!Number.isSafeInteger(request.id)) throw new Error("Invalid request id");
      id = request.id;
      const value = await invoke(request.method, request.params?.[0]);
      write(JSON.stringify({ id, result: { value } }) + "\n");
    } catch (err) {
      write(JSON.stringify({ id: id ?? null, error: err.message || "Engine error" }) + "\n");
    }
  });
  input.on("close", () => { close(); process.exit(0); });
}
