// The Wails host binds one request method. The optional legacy shell uses events.
const shell = () => globalThis.go?.main?.Engine;
const byId = id => document.getElementById(id);
const openUrl = url => shell() ? runtime.BrowserOpenURL(url) : Neutralino.os.open(url);
const pending = new Map(), listening = new Set();
const operationId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, "0")).join("");

// Register legacy listeners once on first use. Match both operation and request.
function registerEngineEvents(method) {
  if (!method || listening.has(method)) return;
  const ticket = detail => pending.get(method + ":" + detail?.requestId);
  Neutralino.events.on(method + ":response", ({detail}) => ticket(detail)?.resolve(detail.result));
  Neutralino.events.on(method + ":error", ({detail}) => ticket(detail)?.reject(detail.message));
  listening.add(method);
}

async function callEngine(method, data = {}, options = {}) {
  const host = shell(), review = method === "reviewPackageSource";
  const deadlines = { refreshWatched: 125000, resolveComparison: 35000, compareReleases: 185000, assessInstallRisk: 120000 };
  const delay = review ? Math.min(2147483647, Math.max(120000, Number(options.timeoutMs) || 0)) :
    Object.hasOwn(deadlines, method) ? deadlines[method] : 30000;
  const id = host ? null : crypto.randomUUID(), key = method + ":" + id;
  let timer;
  try {
    return await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(review
        ? "LLM 源码复核等待超时；后台可能仍在处理，请确认原任务结束后再重试。" : "请求超时"), delay);
      if (host) return void host.Call(method, data).then(resolve, reject);
      registerEngineEvents(method);
      pending.set(key, { resolve, reject });
      Promise.resolve(Neutralino.extensions.dispatch("js.npmsafe.core", method, { ...data, _requestId: id })).catch(reject);
    });
  } catch (error) {
    throw error instanceof Error ? error : new Error(error || "Engine error");
  } finally {
    clearTimeout(timer);
    if (!host) pending.delete(key);
  }
}

// Match the stable release format and numeric ordering in updates.go.
function isNewerRelease(candidate, current) {
  const stable = value => typeof value === "string" && /^\d{1,8}\.\d{1,8}\.\d{1,8}$/.test(value);
  if (!stable(candidate) || !stable(current)) return false;
  const next = candidate.split(".").map(Number);
  const local = current.split(".").map(Number);
  const index = next.findIndex((part, i) => part !== local[i]);
  return index !== -1 && next[index] > local[index];
}

async function checkForUpdates() {
  const latest = "https://github.com/nisconder/npm-safe-desktop/releases/latest";
  try {
    const info = await Neutralino.updater.checkForUpdates(latest + "/download/update_manifest_v2.json");
    if (!isNewerRelease(info.version, NL_APPVERSION)) return;
    const full = info.data?.requiresFullDownload === true || info.requiresFullDownload === true;
    const prompt = full ? "需要下载完整安装包以更新运行环境。是否打开下载页面？" : "是否立即更新？";
    if (await Neutralino.os.showMessageBox("更新", `发现新版本 ${info.version}，${prompt}`, "YES_NO", "QUESTION") !== "YES") return;
    if (full) return await openUrl(latest);
    await Neutralino.updater.install();
    await Neutralino.app.restartProcess();
  } catch { /* Offline or no update. */ }
}

function setStatus(message, type = "") {
  const bar = byId("status-bar");
  bar.textContent = message;
  bar.className = `status-bar ${type}`;
}

async function runAction(button, work, failure) {
  if (button?.disabled) return;
  const label = button?.textContent;
  if (button) { button.disabled = true; button.textContent = "处理中…"; }
  try { await work(); }
  catch (error) {
    const message = error?.message || String(error);
    failure?.(message);
    setStatus(message, "error");
  } finally {
    if (button) { button.disabled = false; button.textContent = label; }
  }
}
const errorPanel = (message, title = "加载失败") =>
  `<div class="card"><div class="card-title" style="color:var(--md-error)">${title}</div>${esc(message)}</div>`;
const getSetting = key => callEngine("getSetting", { key });
const setSetting = (key, value) => callEngine("setSetting", { key, value });
const THEME_KEY = "npm-safe-theme", LAST_TAB_KEY = "npm-safe-last-tab";
const edited = new Set();
function persistPref(key, value) {
  edited.add(key);
  try { localStorage.setItem(key, value); } catch { /* Storage may be unavailable. */ }
  void setSetting(key, value).catch(() => {});
}

const panels = {
  overview: renderOverview, watch: () => watchlist.load(), settings: renderInstallGate, rules: renderRules,
  llm: renderLlmConfig, check: null, search: null,
};
let currentTab = "overview", expanded = false;
function updateNavigation() {
  const root = ({ search: "check", rules: "settings", llm: "settings" })[currentTab] || currentTab;
  const active = expanded ? currentTab : root;
  document.body.classList.toggle("expanded-nav", expanded);
  byId("nav-toggle").textContent = expanded ? "收起分组入口" : "展开全部入口";
  byId("nav-toggle").setAttribute("aria-expanded", String(expanded));
  for (const item of document.querySelectorAll(".nav-item")) {
    const selected = item.dataset.tab === active;
    item.classList.toggle("active", selected);
    if (selected) item.setAttribute("aria-current", "page");
    else item.removeAttribute("aria-current");
    if (selected) byId("top-title").textContent = item.textContent.trim();
  }
  for (const key of ["check", "settings"]) byId(key + "-tabs").hidden = expanded || key !== root;
  for (const btn of document.querySelectorAll("[data-page]")) btn.setAttribute("aria-pressed", String(btn.dataset.page === currentTab));
}
function switchTab(tab, save = true) {
  if (!Object.hasOwn(panels, tab)) return;
  if (currentTab !== tab) setStatus("就绪");
  currentTab = tab;
  updateNavigation();
  for (const panel of document.querySelectorAll(".tab-panel")) panel.classList.toggle("active", panel.id === "tab-" + tab);
  byId("new-check").hidden = tab !== "overview";
  document.querySelector(".app-main").scrollTop = 0;
  if (save) persistPref(LAST_TAB_KEY, tab);
  void panels[tab]?.();
}

async function preferences() {
  const apply = name => document.body.classList.toggle("light-theme", name === "light");
  let tab;
  try {
    apply(localStorage.getItem(THEME_KEY));
    expanded = localStorage.getItem("npm-safe-expanded-nav") === "true";
    tab = localStorage.getItem(LAST_TAB_KEY);
  } catch { /* Disk preferences still work. */ }
  try {
    const read = async (key, old) => (await getSetting(key)) ?? getSetting(old);
    const [theme, last] = await Promise.all([read(THEME_KEY, "theme"), read(LAST_TAB_KEY, "lastTab")]);
    if (!edited.has(THEME_KEY) && ["light", "dark"].includes(theme)) apply(theme);
    if (Object.hasOwn(panels, last)) tab = last;
  } catch { /* Use local preferences if the engine is unavailable. */ }
  if (!edited.has(LAST_TAB_KEY)) switchTab(Object.hasOwn(panels, tab) ? tab : "overview", false);
}

const risks = { low: ["Low", "低风险", "safe"], medium: ["Medium", "需审查", "suspicious"], high: ["High", "高风险", "dangerous"] };
const checkLabels = { pass: ["✓", "通过"], warning: ["!", "注意"], danger: ["×", "失败"], unknown: ["?", "未知"] };
const packageKind = r => r.packageKind === "dsh-plugin" ? "DSH 插件" : "npm 包";
let activeRiskCard = null;
const sourceReviewInFlight = new Set();
function sourceReviewTimeout({timeoutMs}) {
  const timeout = Number(timeoutMs);
  return Number.isFinite(timeout) && timeout > 0 ? Math.min(2147483647, timeout * 2 + 130000) : 120000;
}
const isMalicious = r => r?.status === "complete" && r.verdict === "malicious";
function riskVerdictMarkup(result, card) {
  const malicious = card?.malicious || isMalicious(card?.review.report);
  const [en, zh] = malicious ? risks.high : Object.hasOwn(risks, result.riskLevel) ? risks[result.riskLevel] : risks.medium;
  return `<span class="risk-verdict-label">${malicious ? "总体风险" : "静态风险"}</span>
    <strong>${zh}</strong><span lang="en">${en}</span>`;
}

const count = x => Number.isFinite(x) && x >= 0 ? x.toLocaleString("zh-CN") : "0";
const note = (message, kind = "") => message ? `<p class="source-review-${kind}">${esc(message)}</p>` : "";
function reportMarkup(r) {
  const { status, verdict, coverage: c, evidenceOffsetCorrections: fixes } = r;
  const malicious = isMalicious(r), complete = status === "complete";
  const tone = malicious ? "danger" : !complete || verdict === "unknown" ? "warning" : "reviewed";
  const title = !complete ? (status === "skipped" ? "源码复核未执行" : "源码复核失败")
    : malicious ? "发现恶意行为，整体风险已标为高风险"
    : verdict === "benign" ? "本次证据未发现恶意行为" : "证据不足，结论未知";
  const coverage = { complete: "完整", partial: "部分", failed: "失败" }[c?.sourceCoverage] ?? "未提供";
  const detail = c ? ` · ${count(c.shownFiles)} / ${count(c.candidateFiles)} 个候选文件；${count(c.shownChars)} / ${count(c.decodedChars)} 字符` : "";
  const metrics = {
    状态: status, 结论: verdict, 模型调用: count(r.calls), "累计发送源码字符（含重复）": count(r.sourceCharsSent),
    初始源码覆盖: coverage + detail, 补充新增覆盖字符: count(r.newlyCoveredChars),
  };
  const findings = Array.isArray(r.findings) ? r.findings : [];
  const evidence = findings.slice(0, 10).map(f => `<li><strong>${esc(f.ruleName || f.ruleId || "源码证据")}</strong>
    ${note(f.message)}${note(f.filePath && [f.filePath, f.lineNumber].filter(Boolean).join(":"), "location")}
    ${note(f.recommendation && "建议：" + f.recommendation)}</li>`).join("");
  const diagnostic = message => note(message, "diagnostic");
  return `<div class="source-review-result ${tone}"><strong>${title}</strong>
    <dl class="source-review-metrics">${Object.entries(metrics).map(([k, v]) =>
      `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>
    ${diagnostic(r.historyWriteFailed && "检查历史写入失败，本次复核结果仍可查看。")}
    ${note(r.summary)}${diagnostic(r.reason && "诊断：" + r.reason)}
    ${diagnostic(r.sourceRequestFailure && "模型的补充源码请求未通过校验，未提供额外源码；最终判断仍限于原有证据。")}
    ${diagnostic(Array.isArray(fixes) && fixes.length && `已按所提供源码的唯一逐字引用校正 ${count(fixes.length)} 处坐标；引用仍经过完整校验。`)}
    ${evidence ? `<ol class="source-review-findings">${evidence}</ol>` : ""}
    ${note(findings.length > 10 && `显示前 10 项，共 ${count(findings.length)} 项证据。`)}
    ${note(c?.caveat || "复核结论限于本次发送给模型的源码证据，未覆盖内容仍可能存在风险。", "caveat")}
    ${note("静态安全分保持独立；源码复核不会降低已有静态风险。", "caveat")}</div>`;
}

function sourceReviewMarkup({review, name, version, key, exactVersion}) {
  const busy = sourceReviewInFlight.has(key);
  const content = !exactVersion ? "需要先获得确定的 npm 发布版本，才能进行源码复核。"
    : busy ? '<p role="status">正在获取发布源码并等待模型复核，最多两轮模型请求；可继续查看其他包。</p>'
    : review.error ? `<div class="source-review-result warning"><strong>源码复核未完成</strong>${note(review.error)}
      ${review.needsSettings ? '<button class="btn text" data-open-llm-settings>打开 LLM 设置</button>' : ""}</div>`
    : review.report ? reportMarkup(review.report) : "<p>尚未调用模型。风险卡的分数与发现来自静态检查。</p>";
  return `<div class="source-review-header"><h4>LLM 源码复核</h4>
    <button class="btn outlined" data-source-review ${busy || !exactVersion ? "disabled" : ""}>
      ${busy ? "正在复核..." : "LLM 源码复核"}</button></div>
    <p class="source-review-scope">将 ${esc(name)}@${esc(version)} 的发布源码证据发送到已配置的模型；需启用源码复核。</p>${content}`;
}

const riskPart = name => byId("check-result").querySelector("[data-" + name + "]");
const onRiskClick = (name, fn) => riskPart(name)?.addEventListener("click", fn);
function bindSourceReview(card) {
  onRiskClick("source-review", () => handleSourceReview(card));
  onRiskClick("open-llm-settings", () => document.querySelector('.nav-item[data-tab="llm"]')?.click());
}
function updateSourceReview(card) {
  if (activeRiskCard !== card) return;
  const panel = riskPart("source-review-panel"), verdict = riskPart("risk-verdict");
  if (panel) panel.innerHTML = sourceReviewMarkup(card);
  if (verdict) verdict.innerHTML = riskVerdictMarkup(card.assessment, card);
  riskPart("risk-card")?.classList.toggle("risk-source-malicious", !!card.malicious || isMalicious(card.review.report));
  refreshDecision(card);
  bindSourceReview(card);
}

async function handleSourceReview(card) {
  if (activeRiskCard !== card || !card.exactVersion || sourceReviewInFlight.has(card.key)) return;
  sourceReviewInFlight.add(card.key);
  card.review = {};
  updateSourceReview(card);
  try {
    const status = await callEngine("getLlmStatus", {});
    if (activeRiskCard !== card) return;
    const missing = [];
    if (!status.enabled) missing.push("启用 LLM 扫描");
    if (!status.configured) missing.push("配置模型与 API 密钥");
    if (!status.sourceReview) missing.push("启用 LLM 源码复核");
    if (missing.length) {
      card.review = { needsSettings: true, error: `请在 LLM 设置中${missing.join("、")}并保存，然后重试。` };
      return;
    }
    const result = await callEngine("reviewPackageSource", { name: card.name, version: card.version }, {
      timeoutMs: sourceReviewTimeout(status),
    });
    if (result.packageName !== card.name || result.latestVersion !== card.version) {
      throw new Error("源码复核返回的包或版本与当前风险卡不一致，请重新检查。");
    }
    if (!result.security?.sourceReview) throw new Error("源码复核未返回结果，请检查 LLM 设置与后端诊断。");
    const { sourceReview, overallLevel, staticScan } = result.security;
    if (isMalicious(sourceReview)) card.malicious = true;
    const unresolved = overallLevel !== "safe" || staticScan?.contentScan?.status !== "complete" ||
      staticScan.contentScan.integrityVerified !== true || staticScan.contentScan.startupAnalysis?.reviews?.length > 0 ||
      staticScan.contentScan.startupAnalysis?.deferredRuntimePaths > 0;
    card.review = { unresolved, report: { ...sourceReview, historyWriteFailed: result.historyWriteFailed } };
  } catch (err) {
    card.review = { error: err.message ?? "源码复核失败" };
  } finally {
    sourceReviewInFlight.delete(card.key);
    // A newer card for the same version only needs its button re-enabled.
    if (activeRiskCard?.key === card.key) updateSourceReview(activeRiskCard);
  }
}

function checkRow({status, label, detail}) {
  const [icon, text] = Object.hasOwn(checkLabels, status) ? checkLabels[status] : checkLabels.unknown;
  return `<div class="risk-check ${esc(status)}"><span class="risk-check-icon" aria-hidden="true">${icon}</span>
    <div><div class="risk-check-label">${esc(label)}</div><div class="risk-check-detail">${esc(detail)}</div></div>
    <span class="risk-check-status">${text}</span></div>`;
}
function findingLocation({ filePath, lineNumber }) {
  if (typeof filePath !== "string" || !filePath || filePath.length > 512) return "";
  const line = Number.isSafeInteger(lineNumber) && lineNumber > 0 ? ":" + lineNumber : "";
  return `<p class="risk-location"><span>证据位置</span> <code dir="ltr">${esc(filePath + line)}</code></p>`;
}
const findingRow = f => `<article class="risk-finding ${esc(f.severity)}">
  <i class="risk-finding-marker" aria-hidden="true"></i><div>
    <div class="risk-finding-title">${esc(f.title)}</div>${findingLocation(f)}<p>${esc(f.detail)}</p>
    <div class="risk-finding-action">建议 · ${esc(f.recommendation)}</div></div></article>`;
function riskSection(title, detail, layout, content) {
  return `<section class="risk-section"><div class="risk-section-heading"><span>${title}</span><small>${detail}</small></div>
    <div class="${layout}">${content}</div></section>`;
}

function checkName(name, kind = "auto") {
  if (byId("check-btn").disabled) return;
  switchTab("check");
  byId("manual-source").hidden = true;
  if (!name) {
    activeRiskCard = null;
    byId("check-result").textContent = "";
  }
  byId("check-name").value = name;
  byId("check-target-kind").value = kind;
  if (name) void handleCheck();
  else byId("check-name").focus();
}

async function handleCheck() {
  const inputField = byId("check-name"), kindField = byId("check-target-kind");
  const input = inputField.value.trim(), targetKind = kindField.value;
  if (byId("check-btn").disabled) return;
  if (!input) {
    setStatus("请输入 npm 包名或 GitHub 地址", "error");
    return inputField.focus();
  }
  return runAction(byId("check-btn"), async () => {
    activeRiskCard = null;
    if (byId("manual-source")) byId("manual-source").hidden = true;
    inputField.disabled = kindField.disabled = true;
    setStatus(`正在生成安装风险卡: ${input} ...`);
    byId("check-result").innerHTML = `
      <div class="preflight-loading">
        <span class="loading-pulse" aria-hidden="true"></span>
        <div><strong>正在核对发布内容</strong><p>识别包类型，检查安装脚本、依赖来源与发布完整性。</p></div>
      </div>`;
    const result = await callEngine("assessInstallRisk", { input, profile: "web", targetKind });
    renderInstallRisk(result, targetKind);
    const { packageName, safetyScore: score, inspectedAt: timestamp, riskLevel, version } = result;
    const origin = workflow.pin(result, targetKind);
    const outcome = workflow.decision(result);
    const level = outcome === "stop" ? "dangerous" : ["missing", "retry", "coverage"].includes(outcome) ? "unknown" :
      Object.hasOwn(risks, riskLevel) ? risks[riskLevel][2] : "unknown";
    const label = `${packageKind(result)}风险卡已生成 · ${packageName}@${version}`;
    if (!origin) return setStatus(label + "。来源无法固定，本次未写入历史。", "error");
    try { await callEngine("addHistory", {
      packageName, level, score, timestamp, origin, ...(result.sourceKind === "npm" && { version }),
    }); }
    catch { return setStatus(label + "。检查历史写入失败，请检查存储权限和磁盘空间。", "error"); }
    if (currentTab === "overview" && byId("history-panel") && !byId("history-panel").hidden) void renderOverview();
    setStatus(label, "success");
  }, message => {
    byId("check-result").innerHTML = `<div class="preflight-error"><strong>无法生成风险卡</strong>
      <p>${esc(message)}</p><span>请确认包名、公开仓库地址和网络连接后重试。</span></div>`;
  }).finally(() => { inputField.disabled = kindField.disabled = false; });
}

function renderList(area, rows, empty, render) {
  area.innerHTML = rows.length ? rows.map(render).join("") : `<div class="empty">${empty}</div>`;
}

// Search only. History always uses the validated stored origin.
function releaseTarget(name, version) {
  return typeof version === "string" && /^\d+\.\d+\.\d+(?:-[\w.-]+)?(?:\+[\w.-]+)?$/.test(version)
    ? name + "@" + version : name;
}

function handleSearch() {
  const query = byId("search-query").value.trim(), area = byId("search-result");
  if (!query) return;
  const size = parseInt(byId("search-size").value, 10) || 20;
  return runAction(byId("search-btn"), async () => {
    setStatus(`正在搜索 ${query} ...`);
    const results = await callEngine("searchPackages", { query, size });
    renderList(area, results, "没有找到匹配的包。", ({package: pkg, searchScore}) => `
      <button class="search-item" data-name="${esc(releaseTarget(pkg.name, pkg.version))}">
        <span class="pkg-name">${esc(releaseTarget(pkg.name, pkg.version))}</span>
        ${pkg.description ? `<span class="pkg-desc">${esc(pkg.description)}</span>` : ""}
        <span class="pkg-meta">相关度 ${(searchScore ?? 0).toFixed(2)}</span>
      </button>`);
    setStatus(`搜索完成，共 ${results.length} 条结果`, "success");
  }, message => { area.innerHTML = errorPanel(message, "搜索失败"); });
}

function handleWatchAdd() {
  const name = byId("watch-name").value.trim();
  if (name) return watchlist.edit("addToWatchlist", name);
}

function settingAction(write) {
  const key = byId("setting-key").value.trim();
  if (!key) return;
  return runAction(byId(write ? "setting-set-btn" : "setting-get-btn"), async () => {
    if (write) {
      await setSetting(key, byId("setting-value").value);
      byId("setting-value").value = "";
    } else {
      const value = await getSetting(key);
      byId("setting-result").innerHTML = `<div class="card card-row"><span>${esc(key)}</span>
        <span class="value">${esc(value ?? "(未设置)")}</span></div>`;
    }
    setStatus(`${write ? "已写入" : "已读取"} ${key}`, "success");
  });
}

const gateThreshold = raw => /^\d+$/.test(raw) && Number(raw) <= 100 ? String(Number(raw)) : null;
function renderInstallGate() {
  return runAction(null, async () => {
    const [enabled, threshold] = await Promise.all(["installGate.enabled", "installGate.threshold"].map(getSetting));
    byId("gate-enabled").checked = enabled === "true";
    byId("gate-threshold").value = gateThreshold(threshold) ?? "85";
  });
}
function handleGateSave() {
  const enabled = byId("gate-enabled").checked, threshold = gateThreshold(byId("gate-threshold").value.trim());
  if (!threshold) return setStatus("无效的阈值，请输入 0-100 之间的整数", "error");
  return runAction(byId("gate-save-btn"), async () => {
    await setSetting("installGate.threshold", threshold);
    await setSetting("installGate.enabled", String(enabled));
    setStatus(enabled ? "安装安全检查已启用" : "安装安全检查已禁用", "success");
  });
}

const badge = (tone, label) => `<span class="badge ${esc(tone)}">${esc(label)}</span>`;
const SEVERITY_LABELS = { low: "低", medium: "中", high: "高", critical: "严重" };
async function renderRules() {
  const list = byId("rules-list"), summary = byId("rules-summary");
  list.innerHTML = '<div class="loading">正在加载规则...</div>';
  summary.textContent = "";
  try {
    const rules = await callEngine("listRules", {});
    summary.textContent = `共 ${rules.length} 条规则，已启用 ${rules.filter(r => r.enabled).length} 条`;
    const options = value => Object.entries(SEVERITY_LABELS).map(([id, label]) =>
      `<option value="${id}" ${value === id ? "selected" : ""}>${label}</option>`).join("");
    renderList(list, rules, "没有已注册的规则。", r => `
      <div class="card rule-card" data-rule-id="${esc(r.id)}">
        <div class="rule-header"><span class="rule-name">${esc(r.name)}</span>
          ${badge(r.enabled ? "safe" : "unknown", r.enabled ? "已启用" : "已禁用")}
          ${badge(r.severity, SEVERITY_LABELS[r.severity] ?? r.severity)}
          <span class="rule-id">${esc(r.id)} · ${esc(r.source)}</span></div>
        <div class="rule-description">${esc(r.description)}</div>
        <div class="rule-controls"><label class="switch-label">
          <input type="checkbox" class="rule-toggle" ${r.enabled ? "checked" : ""}>启用</label>
          <label class="rule-control">严重级别<select class="rule-severity">${options(r.severity)}</select></label>
        </div></div>`);
  } catch (error) { list.innerHTML = errorPanel(error.message); }
}

function changeRule({target}) {
  const ruleId = target.closest(".rule-card")?.dataset.ruleId;
  if (!ruleId) return;
  const toggle = target.type === "checkbox";
  const change = toggle ? { enabled: target.checked } : { severity: target.value };
  const status = toggle ? target.checked ? "已启用" : "已禁用" : "严重级别已更新";
  return runAction(null, async () => {
    await callEngine(toggle ? "setRuleEnabled" : "setRuleSeverity", { ruleId, ...change });
    setStatus(`规则 ${ruleId} ${status}`, "success");
  }).then(renderRules);
}

function handleLoadRulePlugins() {
  return runAction(byId("rules-load-btn"), async () => {
    setStatus("正在加载插件规则…");
    const count = await callEngine("loadRulePlugins");
    await renderRules();
    setStatus(`已加载 ${count} 条插件规则`, "success");
  });
}

function updateLlmReasoningAvailability() {
  byId("llm-reasoning-effort").disabled = byId("llm-provider").value !== "openai";
}

async function renderLlmConfig() {
  const result = byId("llm-result");
  try {
    const status = await callEngine("getLlmStatus", {});
    byId("llm-enabled").checked = status.enabled;
    byId("llm-source-review").checked = status.sourceReview === true;
    byId("llm-api-key").value = "";
    const hint = byId("llm-api-key-hint");
    if (hint) hint.textContent = status.apiKey ? `已配置 (${status.apiKey})` : "未配置";
    byId("llm-provider").value = status.provider;
    byId("llm-model").value = status.model ?? "";
    byId("llm-base-url").value = status.baseUrl ?? "";
    const effort = status.reasoningEffort;
    byId("llm-reasoning-effort").value = ["none", "low", "high", "max"].includes(effort) ? effort : "";
    updateLlmReasoningAvailability();
    byId("llm-max-tokens").value = status.maxTokensConfigured === false ? "" : status.maxTokens ?? "";
    byId("llm-max-input-chars").value = status.maxInputChars ?? 12000;
    const tone = status.enabled && status.configured ? "safe" : "unknown";
    byId("llm-status-text").innerHTML = `${badge(tone, status.enabled ? "已启用" : "已禁用")}
      ${esc(status.provider)} · ${status.configured ? "已配置" : "未配置"}`;
    result.innerHTML = "";
  } catch (error) { result.innerHTML = errorPanel(error.message); }
}

function readLlmMaxTokens() {
  const input = byId("llm-max-tokens");
  if (input.value === "" && !input.validity.badInput) return null;
  const tokens = Number(input.value);
  if (!Number.isSafeInteger(tokens) || tokens < 1) {
    throw new Error("最大输出 Token 数必须是正整数，也可以留空使用模型默认值。");
  }
  return tokens;
}

async function applyLlmSettings() {
  const update = {
    enabled: byId("llm-enabled").checked,
    sourceReview: byId("llm-source-review").checked,
    provider: byId("llm-provider").value,
    model: byId("llm-model").value.trim() || undefined,
    baseUrl: byId("llm-base-url").value.trim() || undefined,
    maxTokens: readLlmMaxTokens(),
    maxInputChars: Number(byId("llm-max-input-chars").value) || undefined,
  };
  if (update.provider === "openai") update.reasoningEffort = byId("llm-reasoning-effort").value || null;
  const apiKey = byId("llm-api-key").value.trim();
  if (apiKey) update.apiKey = apiKey;
  await callEngine("setLlmConfig", update);
}

const handleLlmSave = () => saveLlm(false), handleLlmTest = () => saveLlm(true);
function saveLlm(test) {
  const result = byId("llm-result");
  return runAction(byId(test ? "llm-test-btn" : "llm-save-btn"), async () => {
    setStatus(test ? "正在测试 LLM 连接…" : "正在保存 LLM 配置…");
    await applyLlmSettings();
    byId("llm-api-key").value = "";
    if (!test) {
      await renderLlmConfig();
      return setStatus("LLM 配置已保存", "success");
    }
    if (!(await callEngine("testLlmConnection", {}))) throw new Error("未启用或未配置 API 密钥。");
    result.innerHTML = '<div class="card"><div class="card-title" style="color:var(--md-safe)">连接成功</div>LLM 连接测试通过。</div>';
    setStatus("LLM 连接正常", "success");
  }, message => {
    if (test) result.innerHTML = errorPanel(message, "连接失败");
  });
}

async function handleLlmReset() {
  byId("llm-api-key").value = "";
  await renderLlmConfig();
  setStatus("已恢复当前保存的配置", "success");
}

function formatDate(iso) {
  const d = new Date(iso);
  return Number.isFinite(d.getTime()) ? d.toLocaleString("zh-CN", { year: "numeric", month: "2-digit",
    day: "2-digit", hour: "2-digit", minute: "2-digit" }) : "时间未知";
}
function renderOverview() { return records.load(); }

const entities = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const esc = value => String(value)
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, "�")
  .replace(/[&<>"']/g, c => entities[c]);

function legacyScript(name) {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "js/" + name + ".js";
    script.onload = resolve;
    script.onerror = reject;
    document.head.appendChild(script);
  });
}

async function startApp() {
  if (!shell()) {
    if (!globalThis.NL_PORT) throw new Error("未找到桌面引擎，请通过 npm-safe 应用打开。");
    await Promise.all(["neutralino", "window-controls"].map(legacyScript));
    Neutralino.init();
    Neutralino.events.on("windowClose", () => Neutralino.app.exit());
    globalThis.NpmSafeWindowControls.init();
    void checkForUpdates();
  }
  document.querySelectorAll(".nav-item, [data-page]").forEach(btn => btn.onclick = () => switchTab(btn.dataset.tab || btn.dataset.page));
  byId("nav-toggle").onclick = () => {
    expanded = !expanded;
    try { localStorage.setItem("npm-safe-expanded-nav", String(expanded)); } catch { /* Session only. */ }
    updateNavigation();
  };
  records.init();
  watchlist.init();
  comparison.init();
  ciTrial.init();
  byId("theme-toggle").onclick = () => {
    const light = document.body.classList.toggle("light-theme");
    persistPref(THEME_KEY, light ? "light" : "dark");
  };
  const invalidateCard = () => {
    if (!activeRiskCard) return;
    activeRiskCard = null;
    byId("check-result").innerHTML = '<p class="muted">目标或检查类型已更改，请重新生成风险卡。</p>';
  };
  byId("check-name").addEventListener("input", invalidateCard);
  byId("check-target-kind").addEventListener("change", invalidateCard);
  byId("llm-provider").onchange = updateLlmReasoningAvailability;
  const clicks = {
    check: handleCheck, search: handleSearch, "watch-add": handleWatchAdd,
    "watch-refresh": () => watchlist.refresh(),
    "setting-get": () => settingAction(false), "setting-set": () => settingAction(true), "gate-save": handleGateSave,
    "rules-load": handleLoadRulePlugins, "llm-save": handleLlmSave, "llm-test": handleLlmTest, "llm-reset": handleLlmReset,
  };
  for (const [name, action] of Object.entries(clicks)) byId(name + "-btn").onclick = action;
  for (const [id, button] of [["check-name", "check"], ["search-query", "search"], ["watch-name", "watch-add"]]) {
    byId(id).onkeydown = e => { if (e.key === "Enter" && !e.isComposing) byId(button + "-btn").click(); };
  }
  byId("rules-list").onchange = changeRule;
  byId("new-check").onclick = () => checkName("");
  document.querySelector(".app-main").onclick = event => {
    const button = event.target.closest("button[data-name], button[data-remove], button[data-example], button[data-compare-name], button[data-complete]");
    if (!button) return;
    const { name, remove, example, targetKind, compareName, from, complete } = button.dataset;
    if (remove) void watchlist.edit("removeFromWatchlist", remove);
    else if (compareName) comparison.open(compareName, from);
    else if (complete !== undefined) {
      if (byId("check-btn").disabled) return;
      checkName("");
      const hint = byId("manual-source");
      hint.textContent = `原记录 ${complete} 缺少固定来源。请填写完整的 npm 版本或 GitHub 提交，确认后再检查。`;
      hint.hidden = false;
    } else checkName(name ?? example, targetKind);
  };
  await preferences();
}

void startApp().catch(error => setStatus(error.message || "启动失败", "error"));
