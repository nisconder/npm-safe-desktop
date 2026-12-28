const comparison = (() => {
  let active;
  const element = id => byId("compare-" + id);
  const scanNames = { complete: "完成", partial: "覆盖不全", failed: "失败", unavailable: "未取得" };
  const groupNames = { added: "新增", removed: "不再出现", persisting: "两侧均有",
    unverifiedBefore: "原版本未核实", unverifiedAfter: "目标版本未核实" };
  const kinds = { added: "新增", removed: "移除", changed: "更改" };
  const reasons = { "incompatible-scans": "扫描证据不可比", "unverified-bytes": "归档未核验",
    "missing-entry-coverage": "入口覆盖不足", "unresolved-paths": "存在未解析路径" };
  const operations = { "external-request": "外部请求", "process-launch": "启动进程", "dynamic-code": "动态代码",
    "sensitive-file-read": "读取敏感文件", "file-write": "写入文件", "host-identity": "主机标识" };
  function group(title, data, render, show = false) {
    const more = data.count > data.items.length;
    return `<details class="diff-group" ${show && data.count ? "open" : ""}>
      <summary>${title} <span>${data.count}</span></summary>
      ${data.count ? data.items.map(render).join("") : '<p class="muted">无记录</p>'}
      ${more ? `<p class="muted">仅显示 ${data.items.length} 项，完整内容见原始报告。</p>` : ""}</details>`;
  }
  function finding(f) {
    const location = f.path ? `<code>${esc(f.path)}${f.line ? ":" + esc(f.line) : ""}</code>` : "";
    return `<div class="diff-item"><div>${badge(f.severity, SEVERITY_LABELS[f.severity] ?? "未知")}
      <strong>${esc(f.id)}</strong> ${location}</div>
      <p>${esc(f.message)}</p>${f.recommendation ? `<p class="muted">${esc(f.recommendation)}</p>` : ""}</div>`;
  }
  function change(c) {
    return `<div class="diff-item"><strong>${kinds[c.kind]} <code>${esc(c.path)}</code></strong>
      <p><code>${esc(c.before || "∅")}</code> → <code>${esc(c.after || "∅")}</code></p></div>`;
  }
  function activities(data) {
    if (!data) return '<p class="muted">缺少启动行为记录。</p>';
    const limited = data.status !== "comparable";
    const list = items => items.map(x => esc(x.phase) + " · " + esc(operations[x.operation] ?? x.operation)).join("，") || "未观察到";
    const reason = data.reasons.map(x => esc(reasons[x] ?? x)).join("、");
    return `<details class="diff-group"><summary>启动行为 · ${limited ? "对比受限" : "可对比"}</summary>
      <p class="muted">${reason || (limited ? "扫描证据不足" : "按阶段和操作匹配")}。仅记录可达操作，不能证明实际运行。</p>
      <p>仅在目标版本观察到　${list(data.afterOnly)}</p><p>两侧均观察到　${list(data.shared)}</p>
      <p>仅在原版本观察到　${list(data.beforeOnly)}</p></details>`;
  }
  function side(s, label) {
    return `<div><strong>${label}　${esc(s.version)}</strong>
      <p>深扫${scanNames[s.status] ?? "未知"} · 摘要${s.integrity ? "已核验" : "未核验"}</p>
      <p class="muted">扫描 ${count(s.scanned)} 个文件 · 跳过 ${count(s.skipped)} · 发现 ${count(s.findings)} 项</p>
      ${s.reason ? `<p class="muted">${esc(s.reason)}</p>` : ""}</div>`;
  }
  function markup(data) {
    const same = data.comparable;
    const keys = same ? ["added", "persisting", "removed"] : ["unverifiedBefore", "unverifiedAfter", "persisting"];
    const summary = same ? "两侧归档均已核验，使用相同扫描规则完成深扫。"
      : "未匹配的信号无法确认增减。" + (!data.matchingRules ? "规则指纹不同或缺失。" : "请核对两侧的覆盖和摘要。");
    const pair = x => `<div class="diff-pair"><div>原版本${finding(x.before)}</div><div>目标版本${finding(x.after)}</div></div>`;
    return `<section class="diff-outcome ${same ? "" : "limited"}">
      <h3>${same ? "静态信号可对比" : "静态信号证据不足"}</h3>
      <p>${summary} 此结果不代表批准安装。</p>
      <div class="diff-counts">${keys.map(k => `<span>${groupNames[k]} <strong>${data[k].count}</strong></span>`).join("")}</div>
      </section>
      <div class="diff-pair">${side(data.before, "原版本")}${side(data.after, "目标版本")}</div>
      <h3>静态发现</h3>
      <p class="muted">按规则、文件路径和代码片段或消息匹配。重命名也可能影响匹配。</p>
      ${keys.map(k => group(groupNames[k], data[k], k === "persisting" ? pair : finding, k !== "persisting")).join("")}
      <h3>清单与启动行为</h3>
      <p class="muted">清单来自注册表的两个版本，可独立查看。这里不比较归档内的原始字节。</p>
      ${group("清单变化", data.changes, change, data.changes.count <= 5)}
      ${activities(data.startup)}
      <h3>原始静态报告</h3>
      <p class="muted">上方摘要省略了长文本。展开可查看原始字段，包含第三方发布的内容。</p>
      ${[["before", "原版本"], ["after", "目标版本"], ["changes", "全部清单变化"]].map(([id, label]) =>
        `<details class="diff-group" data-part="${id}"><summary>${label}</summary><div></div></details>`).join("")}`;
  }
  function bindReports(context) {
    for (const node of element("result").querySelectorAll("details[data-part]")) {
      const box = node.querySelector("div");
      let ticket = 0;
      async function read(page) {
        const seq = ++ticket, operationId = context.report;
        box.textContent = "读取中…";
        try {
          const result = await callEngine("comparisonReport", { operationId, part: node.dataset.part, page });
          if (context !== active || context.report !== operationId || seq !== ticket || !node.open) return;
          box.innerHTML = (result.total > 1 ? `<div class="pager">
              <button class="btn btn-sm" data-delta="-1" ${page === 0 ? "disabled" : ""}>上一页</button>
              <span>${page + 1} / ${result.total}</span>
              <button class="btn btn-sm" data-delta="1" ${page + 1 >= result.total ? "disabled" : ""}>下一页</button></div>` : "") +
            "<pre></pre>";
          box.querySelector("pre").textContent = result.text;
          box.onclick = event => {
            const delta = event.target.closest("[data-delta]")?.dataset.delta;
            if (delta) void read(page + Number(delta));
          };
        } catch { if (seq === ticket) box.textContent = "报告读取失败，请重新对比。"; }
      }
      node.ontoggle = () => {
        if (node.open) void read(0);
        else { ticket++; box.textContent = ""; }
      };
    }
  }
  function busy(value) {
    for (const id of ["selector", "resolve", "start"]) element(id).disabled = value;
    element("cancel").hidden = !value;
    element("cancel").disabled = false;
  }
  function forget(context) {
    if (context.report) void callEngine("forgetComparison", { operationId: context.report }).catch(() => {});
    context.report = null;
  }
  function clear(context) {
    forget(context);
    context.pin = null;
    element("confirm").hidden = true;
    element("result").textContent = "";
    element("status").textContent = "";
  }
  function cancel() {
    const task = active?.task;
    if (!task || task.cancelled) return;
    task.cancelled = true;
    element("cancel").disabled = true;
    element("status").textContent = "正在取消…";
    void callEngine("cancelOperation", { operationId: task.id }).catch(() => {});
  }
  async function request(resolve) {
    const context = active;
    if (!context || context.task) return;
    const selector = element("selector").value.trim(), { name, from, pin } = context;
    if (resolve) {
      clear(context);
      if (!selector || selector.length > 256 || /[@/:\\]/.test(selector)) {
        element("status").textContent = "只填写同一个包的版本号、范围或标签。";
        return;
      }
    } else if (!pin || pin.selector !== selector || pin.version === from || !workflow.exact(pin.version)) return;
    const task = context.task = { id: operationId() };
    busy(true);
    element("status").textContent = resolve ? "正在读取注册表元数据…" : "正在下载并检查两份归档…";
    try {
      const result = await callEngine(resolve ? "resolveComparison" : "compareReleases", {
        name, operationId: task.id, ...(resolve ? { selector } : { from, to: pin.version }),
      });
      if (context !== active || task.cancelled || result.name !== name) {
        if (!resolve) void callEngine("forgetComparison", { operationId: task.id }).catch(() => {});
        throw new Error("未采用本次对比结果。");
      }
      if (resolve) {
        if (!workflow.exact(result.version)) throw new Error("未取得精确版本。");
        if (result.version === from) throw new Error("与原版本相同，请换一个版本。");
        context.pin = { selector, version: result.version };
        element("pair").textContent = name + "　" + from + " → " + result.version;
        element("confirm").hidden = false;
        element("status").textContent = "";
      } else {
        context.report = task.id;
        if (result.before.version !== from || result.after.version !== pin.version) throw new Error("版本不匹配。");
        element("confirm").hidden = true;
        context.pin = null;
        element("status").textContent = "";
        element("result").innerHTML = markup(result);
        bindReports(context);
      }
    } catch (error) {
      if (context === active) element("status").textContent = task.cancelled ? "已取消。" : error.message || "对比失败，请重试。";
    } finally {
      context.task = null;
      if (context === active) busy(false);
    }
  }
  function open(name, from) {
    if (active || !workflow.nameOK(name) || !workflow.exact(from)) return;
    active = { name, from };
    clear(active);
    busy(false);
    element("base").textContent = "原版本　" + name + "@" + from;
    element("selector").value = "";
    element("dialog").showModal();
    element("dialog").scrollTop = 0;
    element("selector").focus();
  }
  function init() {
    element("form").onsubmit = event => { event.preventDefault(); void request(true); };
    element("selector").oninput = () => { if (active && !active.task) clear(active); };
    element("start").onclick = () => request(false);
    element("cancel").onclick = cancel;
    element("close").onclick = () => element("dialog").close();
    element("dialog").onclose = () => {
      if (!active) return;
      cancel();
      clear(active);
      active = undefined;
    };
  }
  return { init, open };
})();
