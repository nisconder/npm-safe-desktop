// Local trial. Keep only display fields, never project paths, source snippets,
// arbitrary diagnostics or model responses. File contents never enter the IPC.
const ciTrial = (() => {
  const maxBytes = 4 * 1024 * 1024;
  const reasons = { "scan-error": "扫描出错", advisory: "命中公告", critical: "严重发现", unavailable: "版本不可用",
    incomplete: "深扫不完整", "history-error": "历史写入失败", threshold: "达到拦截阈值" };
  const levels = { unknown: "未知", dangerous: "危险", suspicious: "可疑", safe: "低风险" };
  const order = ["unknown", "dangerous", "suspicious", "safe"];
  const labels = { all: "全部", block: "阻断", review: "可选复核", rest: "其余" };
  const record = x => x && typeof x === "object" && !Array.isArray(x);
  const integer = n => Number.isSafeInteger(n) && n >= 0;
  const known = (dict, key) => typeof key === "string" && Object.hasOwn(dict, key);
  function review(row) {
    const hints = [];
    if (row.level !== "safe") hints.push(levels[row.level]);
    if (row.findingCount) hints.push(row.findingCount + " 条发现");
    if (row.deferred) hints.push(row.deferred + " 条延后路径");
    if (row.reviews) hints.push(row.reviews + " 条启动复核");
    if (row.reviewRoute) hints.push("需要复核");
    if (row.sourceGap) hints.push("源码复核未定");
    if (row.maliciousReview) hints.push("源码复核发现恶意行为");
    if (row.advisoryGap) hints.push("公告不可用");
    return hints;
  }
  const group = row => row.blockingReasons.length ? "block" : review(row).length ? "review" : "rest";
  function summary(rows) {
    const out = { block: 0, review: 0, rest: 0 };
    for (const row of rows) out[group(row)]++;
    return out;
  }

  // Validate the summary independently. A failed lookup and a scan exception
  // are both blocked but only the latter increments the CLI's error counter.
  function project(input) {
    function invalid() { throw new Error("无法核对报告，请使用完整的 npm-safe ci --json 输出。"); }
    if (!record(input) || !Array.isArray(input.packages) || input.packages.length > 10000 ||
        input.packages.length !== input.dependencyCount || typeof input.failed !== "boolean" ||
        typeof input.deep !== "boolean" || !known(levels, input.failLevel) || !record(input.summary) ||
        ![undefined, "npm-public", "custom"].includes(input.registryScope) ||
        typeof input.scannedAt !== "string" || !Number.isFinite(Date.parse(input.scannedAt)) ||
        new Date(input.scannedAt).toISOString() !== input.scannedAt) invalid();
    const observed = { safe: 0, suspicious: 0, dangerous: 0, unknown: 0, errors: 0, deepIncomplete: 0 };
    const packages = input.packages.map(p => {
      if (!record(p) || typeof p.name !== "string" || !workflow.nameOK(p.name.replace(/[A-Z]/g, c => c.toLowerCase())) ||
          typeof p.exists !== "boolean" || typeof p.version !== "string" || p.version.length > 256 ||
          !known(levels, p.level) || !integer(p.findingCount) || !Number.isFinite(p.score) || p.score < 0 || p.score > 100 ||
          !Array.isArray(p.blockingReasons) || !p.blockingReasons.every(r => known(reasons, r)) ||
          new Set(p.blockingReasons).size !== p.blockingReasons.length) invalid();
      const exact = workflow.exact(p.version), status = p.deepScanStatus;
      if (![undefined, "complete", "partial", "failed"].includes(status)) invalid();
      const has = key => p.blockingReasons.includes(key);
      if (has("scan-error") || p.error !== undefined) {
        if (p.exists || p.level !== "unknown" || typeof p.error !== "string" || p.blockingReasons.length !== 1 ||
            (!has("scan-error") && !has("unavailable")) || status !== undefined) invalid();
        if (has("scan-error")) observed.errors++;
        else observed.unknown++;
      } else {
        if (!exact || p.exists === has("unavailable") ||
            has("threshold") !== (order.indexOf(p.level) <= order.indexOf(input.failLevel)) ||
            has("incomplete") !== ((input.deep || status !== undefined) && status !== "complete") ||
            has("advisory") !== (p.malwareAdvisories?.status === "matched")) invalid();
        observed[p.level]++;
        if (has("incomplete")) observed.deepIncomplete++;
        if (has("history-error")) observed.errors++;
      }
      if (p.startupAnalysis !== undefined && (!record(p.startupAnalysis) ||
          !integer(p.startupAnalysis.deferredRuntimePaths) || !Array.isArray(p.startupAnalysis.reviews))) invalid();
      if (p.malwareAdvisories !== undefined && (!record(p.malwareAdvisories) ||
          !["matched", "no-match", "unavailable", "not-applicable"].includes(p.malwareAdvisories.status))) invalid();
      if (p.sourceReview !== undefined && (!record(p.sourceReview) ||
          !["complete", "skipped", "failed"].includes(p.sourceReview.status) ||
          !["benign", "unknown", "malicious"].includes(p.sourceReview.verdict))) invalid();
      const deferred = p.startupAnalysis?.deferredRuntimePaths ?? 0, reviews = p.startupAnalysis?.reviews ?? [];
      const ids = p.ruleIds ?? [];
      if (!integer(deferred) || !Array.isArray(reviews) || !Array.isArray(ids) || ids.length > 8 ||
          !ids.every(r => typeof r === "string" && /^[a-z0-9-]{1,96}$/.test(r))) invalid();
      return {
        name: p.name, version: exact ? p.version : "未解析", level: p.level,
        blockingReasons: [...p.blockingReasons], deepScanStatus: status, findingCount: p.findingCount,
        deferred, reviews: reviews.length, ruleIds: [...ids],
        reviewRoute: ["manual-review", "unresolved", "source-fallback"].includes(p.reviewRoute),
        advisoryGap: p.malwareAdvisories?.status === "unavailable",
        sourceGap: ["skipped", "failed"].includes(p.sourceReview?.status) || p.sourceReview?.verdict === "unknown",
        maliciousReview: p.sourceReview?.verdict === "malicious",
      };
    });
    if (Object.keys(observed).some(k => input.summary[k] !== observed[k]) ||
        packages.some(r => group(r) === "block") !== input.failed) invalid();
    return { failed: input.failed, failLevel: input.failLevel, deep: input.deep,
      scannedAt: input.scannedAt, registryScope: input.registryScope, packages };
  }
  let report, filter = "all", ticket = 0;
  const verdict = r => r.failed ? "原报告未通过" : "原报告通过";
  const policy = r => `${new Date(r.scannedAt).toLocaleString("zh-CN")} · ${r.deep ? "要求深扫" : "未要求深扫"} · 阈值 ${r.failLevel}`;
  const reason = row => row.blockingReasons.map(key => reasons[key]).join("、");
  function match(card) {
    if (!report || !byId("ci-pair").checked || report.registryScope !== "npm-public" ||
        card?.sourceKind !== "npm" || card.registryScope !== report.registryScope ||
        !workflow.pin(card, "auto") || !Number.isFinite(Date.parse(card.inspectedAt)) ||
        Date.parse(report.scannedAt) > Date.now()) return null;
    const matches = report.packages.filter(r => r.name === card.packageName && r.version === card.version);
    if (matches.length !== 1) return null;
    const row = matches[0];
    const alert = row.maliciousReview || row.level === "dangerous";
    const label = reason(row) || (alert ? "此项未阻断，仍有高风险发现" : "此项未阻断");
    return { blocked: group(row) === "block", alert, label, policy: policy(report), verdict: verdict(report) };
  }
  function draw(page = 0) {
    if (!report) return;
    const query = byId("ci-query").value.trim().toLowerCase();
    const rows = report.packages.filter(r => (filter === "all" || group(r) === filter) &&
      [r.name, r.version, ...r.ruleIds].some(x => x.toLowerCase().includes(query)));
    byId("ci-count").textContent = `共 ${rows.length} 项`;
    for (const b of byId("ci-groups").querySelectorAll("button")) b.setAttribute("aria-pressed", String(b.dataset.group === filter));
    renderList(byId("ci-rows"), rows.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE),
      report.packages.length ? "没有匹配的依赖。" : "空项目，报告中没有依赖。", r => {
        const key = group(r), tone = key === "block" ? "dangerous" : key === "review" ? "suspicious" : "unknown";
        const hints = [reason(r), review(r).join(" · ")].filter(Boolean).join("　");
        return `<article class="record-row"><div class="record-main">
          <div class="record-heading">${badge(tone, labels[key])} <strong class="name">${esc(r.name)}@${esc(r.version)}</strong></div>
          <p>${esc(hints || "报告未列出需要复核的信号")}</p>
          ${r.ruleIds.length ? `<code>${esc(r.ruleIds.join(" · "))}</code>` : ""}</div></article>`;
      });
    pager("ci-pager", page, rows.length, draw);
  }
  function updateCard() { if (activeRiskCard) refreshDecision(activeRiskCard); }
  function clear(keepFile = false) {
    ticket++;
    report = undefined;
    filter = "all";
    byId("ci-pair").checked = false;
    byId("ci-query").value = "";
    if (!keepFile) byId("ci-file").value = "";
    for (const id of ["rows", "pager", "verdict", "count", "groups", "status"]) byId("ci-" + id).textContent = "";
    byId("ci-content").hidden = byId("ci-clear").hidden = true;
    updateCard();
  }
  async function load(file) {
    if (!file) return;
    clear(true);
    const seq = ticket;
    const status = byId("ci-status");
    if (file.size > maxBytes) {
      byId("ci-file").value = "";
      status.textContent = "文件超过 4 MiB 的试用上限。";
      return;
    }
    status.textContent = "正在读取…";
    byId("ci-clear").hidden = false;
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (ticket !== seq) return;
      const encoding = bytes[0] === 255 && bytes[1] === 254 ? "utf-16le" : "utf-8";
      const data = new TextDecoder(encoding, { fatal: true }).decode(bytes);
      report = project(JSON.parse(data));
    } catch {
      if (ticket !== seq) return;
      status.textContent = "无法核对，请选择完整的 npm-safe ci --json 文件。最多 10,000 项，依赖、汇总和结论须一致。";
      byId("ci-file").value = "";
      byId("ci-clear").hidden = true;
      return;
    }
    const counts = { all: report.packages.length, ...summary(report.packages) };
    const pairable = report.registryScope === "npm-public" && Date.parse(report.scannedAt) <= Date.now() && counts.all > 0;
    byId("ci-pair").disabled = !pairable;
    status.textContent = pairable ? "已读取官方 npm 源的报告。并排参考仅适用于唯一匹配的精确版本。"
      : "未核对到可关联的官方源、时间和依赖，仅在此处显示。";
    byId("ci-verdict").innerHTML = `<strong class="${report.failed ? "dangerous" : "safe"}">${verdict(report)}</strong>
      <span>${esc(policy(report))}</span><p>按原报告的阻断原因分组。可选复核不会改变构建结论。</p>`;
    byId("ci-groups").innerHTML = Object.entries(counts).map(([key, n]) =>
      `<button data-group="${key}">${labels[key]} <strong>${n}</strong></button>`).join("");
    byId("ci-content").hidden = false;
    draw();
  }
  function init() {
    byId("ci-file").onchange = event => load(event.target.files[0]);
    byId("ci-clear").onclick = () => clear();
    byId("ci-query").oninput = () => draw();
    byId("ci-pair").onchange = updateCard;
    byId("ci-groups").onclick = event => {
      const button = event.target.closest("[data-group]");
      if (button) { filter = button.dataset.group; draw(); }
    };
  }
  return { init, match, project, summary };
})();
