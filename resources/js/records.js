// History and file reports are independent data sources. Only a user action
// on a validated pin can issue a registry or GitHub request.
const PAGE_SIZE = 12;
function pager(id, page, total, change) {
  const area = byId(id);
  const pages = Math.ceil(total / PAGE_SIZE);
  area.innerHTML = pages > 1 ? `
    <button class="btn btn-sm" data-step="-1" ${page === 0 ? "disabled" : ""}>上一页</button>
    <span>${page + 1} / ${pages}</span>
    <button class="btn btn-sm" data-step="1" ${page + 1 >= pages ? "disabled" : ""}>下一页</button>` : "";
  area.onclick = e => {
    const step = e.target.closest("button")?.dataset.step;
    if (step) {
      change(page + Number(step));
      area.closest(".records-card")?.scrollIntoView({ block: "start" });
    }
  };
}
const records = (() => {
  let entries = [], page = 0, filter = "all", ticket = 0;
  const labels = { safe: "低风险", suspicious: "可疑", dangerous: "危险", unknown: "未知" };
  const level = item => Object.hasOwn(labels, item.level) ? item.level : "unknown";
  const day = date => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000;
  function stats() {
    const week = Array(7).fill(0), start = day(new Date()) - 6;
    const counts = { safe: 0, suspicious: 0, dangerous: 0, unknown: 0 };
    let sum = 0, count = 0;
    for (const entry of entries) {
      const index = day(new Date(entry.timestamp)) - start;
      if (index >= 0 && index < 7) week[index]++;
      counts[level(entry)]++;
      if (Number.isFinite(entry.score)) { sum += entry.score; count++; }
    }
    byId("total-count").textContent = entries.length;
    for (const [key, n] of Object.entries(counts)) byId("risk-" + key).textContent = n;
    byId("weekly-count").textContent = week.reduce((a, b) => a + b, 0);
    const max = Math.max(1, ...week);
    byId("weekly-chart").innerHTML = week.map((n, i) =>
      `<div class="mini-bar" style="height:${100 * n / max}%" title="${i === 6 ? "今天" : (6-i) + " 天前"}检查 ${n} 次"></div>`).join("");
    byId("gauge-summary").textContent = count ? `平均分 ${Math.round(sum / count)}/100（${count} 次检查）` : "暂无评分";
  }
  function row(h) {
    const pin = workflow.target(h), npm = pin?.source === "npm", tone = level(h);
    const name = esc(h.packageName);
    const title = npm ? esc(pin.input) : name;
    const source = !pin ? "来源或固定版本缺失" : (npm ? "npm" : "GitHub") + " · " +
      (h.origin ? workflow.types[pin.kind] : "原检查类型未记录，复查时自动识别");
    const actions = !pin ? `<button class="btn btn-sm" data-complete="${name}">补充来源</button>`
      : `<button class="btn btn-sm" data-name="${esc(pin.input)}" data-target-kind="${pin.kind}">${npm ? "复查此版本" : "复查此提交"}</button>
        ${npm ? `<button class="btn btn-sm text" data-compare-name="${name}" data-from="${esc(h.version)}">版本对比</button>
          <button class="btn btn-sm text" data-name="${name}@latest" data-target-kind="${pin.kind}">另查最新版</button>` : ""}`;
    return `<article class="record-row">
      <div class="record-main"><div class="record-heading">${badge(tone, labels[tone])}
        <strong class="name">${title}</strong><span class="muted">${Number.isFinite(h.score) ? h.score + "/100" : ""}</span></div>
        ${pin?.source === "github" ? `<code class="commit-pin">${esc(pin.input)}</code>` : ""}
        <p class="muted">${source} · ${formatDate(h.timestamp)}</p></div>
      <div class="actions">${actions}</div></article>`;
  }
  function draw(next = 0) {
    const query = (byId("history-query").value || "").trim().toLowerCase();
    const visible = entries.filter(h => (filter === "all" || level(h) === filter) &&
      [h.packageName, h.version, workflow.target(h)?.input].some(k => typeof k === "string" && k.toLowerCase().includes(query)));
    for (const btn of byId("risk-bars").querySelectorAll("button")) {
      btn.setAttribute("aria-pressed", String(btn.dataset.level === filter));
    }
    page = Math.max(0, Math.min(next, Math.ceil(visible.length / PAGE_SIZE) - 1));
    byId("history-count").textContent = `共 ${visible.length} 条`;
    renderList(byId("recent-checks"), visible.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE),
      entries.length ? "没有匹配的记录，请调整筛选条件。" : "还没有记录，检查一个包后即可在这里复查。", row);
    pager("history-pager", page, visible.length, draw);
  }
  async function load() {
    const seq = ++ticket;
    byId("history-count").textContent = "读取中…";
    try {
      const list = await callEngine("getHistory");
      if (seq !== ticket) return;
      entries = list;
      stats();
      draw(page);
    } catch {
      if (seq !== ticket) return;
      entries = [];
      stats();
      draw();
      byId("recent-checks").innerHTML = errorPanel("请重新读取本地历史。", "记录读取失败");
    }
  }
  function init() {
    byId("history-query").oninput = () => draw();
    byId("history-refresh").onclick = load;
    byId("risk-bars").onclick = event => {
      const button = event.target.closest("button[data-level]");
      if (!button) return;
      filter = button.dataset.level;
      draw();
    };
    function show(report) {
      byId("history-panel").hidden = report;
      byId("ci-panel").hidden = !report;
      byId("show-history").setAttribute("aria-pressed", String(!report));
      byId("show-ci").setAttribute("aria-pressed", String(report));
      if (!report) void load();
    }
    byId("show-history").onclick = () => show(false);
    byId("show-ci").onclick = () => show(true);
  }
  return { init, load };
})();
