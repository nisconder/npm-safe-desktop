const watchlist = (() => {
  const state = new Map(), cells = new Map();
  let names = [], batch, loading = false, editing = false, unavailable = false;
  const labels = { updated: "已更新", failed: "刷新失败，可能仍为旧数据", pending: "未完成", waiting: "等待中",
    running: "正在刷新…", removed: "已取消关注，跳过" };
  const progress = message => { byId("watch-progress").textContent = message; };
  function mark(name, status) {
    state.set(name, status);
    const el = cells.get(name);
    if (el) {
      el.textContent = labels[status] || "";
      el.className = "watch-state " + (status || "");
    }
  }
  function controls() {
    const busy = !!batch || loading || editing;
    const start = byId("watch-refresh-btn");
    start.textContent = `刷新关注项（${names.length}）`;
    start.disabled = busy || !names.length || unavailable;
    byId("watch-add-btn").disabled = busy;
    byId("watch-name").disabled = busy;
    for (const button of byId("watch-result").querySelectorAll("[data-remove]")) button.disabled = busy;
    const failed = names.filter(name => state.get(name) === "failed").length;
    const pending = names.filter(name => state.get(name) === "pending").length;
    byId("watch-retry").hidden = busy || !failed;
    byId("watch-retry").textContent = `重试失败项（${failed}）`;
    byId("watch-resume").hidden = busy || !pending;
    byId("watch-resume").textContent = `继续未完成项（${pending}）`;
    byId("watch-cancel").hidden = !batch;
    byId("watch-cancel").disabled = !!batch?.stopped;
    byId("watch-reload").hidden = busy || !unavailable;
  }
  async function read() {
    const listed = await callEngine("getWatchlist");
    if (!Array.isArray(listed) || listed.some(x => typeof x !== "string" || !x)) throw new Error();
    const latest = new Set(listed);
    names = [...latest];
    for (const name of state.keys()) if (!latest.has(name)) state.delete(name);
    const area = byId("watch-result");
    renderList(area, names, "还没有关注的包。添加一个包后即可刷新。", name => `
      <div class="list-item"><div><strong class="name">${esc(name)}</strong><p class="watch-state"></p></div>
        <div class="actions">
          <button class="btn btn-sm" data-name="${esc(name)}">检查</button>
          <button class="btn btn-sm btn-danger" data-remove="${esc(name)}">移除</button>
        </div>
      </div>`);
    cells.clear();
    area.querySelectorAll(".watch-state").forEach((el, i) => {
      const name = names[i];
      cells.set(name, el);
      if (state.has(name)) mark(name, state.get(name));
    });
    unavailable = false;
    controls();
  }
  function failure() {
    unavailable = true;
    progress("读取清单失败。当前列表可能已过期，请重试。");
  }
  async function load() {
    if (batch || loading || editing) return;
    loading = true;
    controls();
    try { await read(); progress(""); }
    catch { failure(); }
    finally { loading = false; controls(); }
  }
  async function edit(method, name) {
    if (!name || batch || loading || editing) return;
    const add = method === "addToWatchlist";
    if (add && !workflow.nameOK(name)) return setStatus("请输入不含版本的 npm 包名。", "error");
    editing = true;
    controls();
    try {
      await callEngine(method, { name });
      if (add) byId("watch-name").value = "";
      else state.delete(name);
      setStatus(add ? "已添加关注项" : "已移除关注项", "success");
      progress("");
      try { await read(); } catch { failure(); }
    } catch { setStatus(add ? "添加失败，请确认包名和网络连接。" : "移除失败，请重新读取清单。", "error"); }
    finally { editing = false; controls(); }
  }
  function cancel() {
    if (!batch || batch.stopped) return;
    batch.stopped = true;
    progress("正在取消，已完成项会保留。");
    controls();
    if (batch.id) void callEngine("cancelOperation", { operationId: batch.id }).catch(() => {});
  }
  async function refresh(only) {
    if (batch || loading || editing) return;
    const task = batch = { stopped: false };
    const meter = byId("watch-meter");
    controls();
    progress("正在核对当前关注清单…");
    try {
      await read();
      const queue = names.filter(n => !only || state.get(n) === only);
      if (!queue.length) return progress(names.length ? "当前清单中没有待处理项。" : "关注清单为空。");
      for (const n of queue) mark(n, "waiting");
      meter.max = queue.length;
      meter.value = 0;
      meter.hidden = false;
      let done = 0, failed = 0, removed = 0, pending = 0;
      for (const name of queue) {
        if (task.stopped) { mark(name, "pending"); pending++; continue; }
        task.id = operationId();
        progress(`已处理 ${meter.value} / ${queue.length} · ${name}`);
        mark(name, "running");
        try {
          const value = await callEngine("refreshWatched", { name, operationId: task.id });
          if (value === "removed") { removed++; mark(name, "removed"); }
          else if (value === "updated") { done++; mark(name, "updated"); }
          else throw new Error();
        } catch {
          if (task.stopped) { pending++; mark(name, "pending"); }
          else { failed++; mark(name, "failed"); }
        }
        task.id = undefined;
        meter.value = done + failed + removed;
      }
      if (removed) await read();
      const summary = [`已更新 ${done} 项`, failed && `失败 ${failed} 项`, removed && `已移除 ${removed} 项`,
        pending && `未完成 ${pending} 项`].filter(Boolean).join(" · ");
      progress((task.stopped ? "已取消 · " : "") + summary);
      setStatus(summary, failed ? "error" : pending ? "" : "success");
    } catch { failure(); }
    finally {
      meter.hidden = true;
      batch = undefined;
      controls();
    }
  }
  function init() {
    byId("watch-cancel").onclick = cancel;
    byId("watch-retry").onclick = () => refresh("failed");
    byId("watch-resume").onclick = () => refresh("pending");
    byId("watch-reload").onclick = load;
  }
  return { init, load, edit, refresh };
})();
