// Cancellable operations shared by the Wails and legacy transports. No client
// supplies a registry URL, a path, or an arbitrary SDK method.
const clip = (value, limit = 240) => typeof value !== "string" ? "" :
  value.length > limit ? value.slice(0, limit) + "…" : value;
const rank = { critical: 0, high: 1, medium: 2, low: 3 };
const finding = f => ({
  id: clip(f.ruleId, 96), severity: f.severity, message: clip(f.message),
  path: clip(f.filePath, 240), line: f.lineNumber, recommendation: clip(f.recommendation),
});
const sample = (rows, project, bySeverity = true) => ({
  count: rows.length,
  items: (bySeverity ? [...rows].sort((a, b) => rank[(a.after ?? a).severity] - rank[(b.after ?? b).severity]) : rows)
    .slice(0, 60).map(project),
});
const side = s => {
  const scan = s.report.contentScan;
  return { version: s.version, status: scan?.status ?? "unavailable", integrity: scan?.integrityVerified === true,
    scanned: scan?.filesScanned, skipped: scan?.filesSkipped, reason: clip(scan?.reason),
    score: s.report.score, findings: s.report.findings.length, scannedAt: s.report.scannedAt };
};
const manifestValue = value => value === undefined ? "" : clip(JSON.stringify(value), 360);

export function comparisonView(diff, name, from, to) {
  const { before, after, findings: f, startupActivities: startup } = diff;
  if (diff.packageName !== name || before.version !== from || after.version !== to ||
      [before, after].some(x => x.report.packageName !== name || x.report.version !== x.version)) {
    throw new Error("比较结果与指定的包或版本不一致。");
  }
  const matchingRules = !!before.report.scannerFingerprint && before.report.scannerFingerprint === after.report.scannerFingerprint;
  const comparable = diff.status === "complete" && matchingRules && !f.unverifiedBefore.length && !f.unverifiedAfter.length &&
    [before, after].every(x => x.report.contentScan?.status === "complete" && x.report.contentScan.integrityVerified === true);
  return {
    name, generatedAt: diff.generatedAt, before: side(before), after: side(after), comparable, matchingRules,
    changes: sample(diff.manifestChanges, c => ({ path: clip(c.path), kind: c.kind,
      before: manifestValue(c.before), after: manifestValue(c.after) }), false),
    added: sample(comparable ? f.added : [], finding), removed: sample(comparable ? f.removed : [], finding),
    persisting: sample(f.persisting, pair => ({ before: finding(pair.before), after: finding(pair.after) })),
    unverifiedBefore: sample(comparable ? [] : [...f.unverifiedBefore, ...f.removed], finding),
    unverifiedAfter: sample(comparable ? [] : [...f.unverifiedAfter, ...f.added], finding),
    startup: startup && { ...startup, status: comparable ? startup.status : "limited" },
  };
}

// Retain only this window's last pair, in memory. Send full static reports
// in pages on explicit request, separate from the bounded comparison summary.
const PAGE = 32 * 1024;
export function desktopWorkflows(engine, parseRegistrySpec) {
  const running = new Map();
  let snapshot;
  const nameOnly = name => {
    if (typeof name !== "string" || parseRegistrySpec(name).name !== name) throw new Error("Invalid name");
  };
  async function run(kind, id, timeout, work, failure) {
    if (typeof id !== "string" || !/^[a-zA-Z0-9_-]{8,80}$/.test(id) || running.has(id) ||
        [...running.values()].some(task => task.kind === kind)) throw new Error("操作无效或上一项仍在处理中。");
    const controller = new AbortController(), { signal } = controller;
    running.set(id, { kind, controller });
    const timer = setTimeout(() => controller.abort("timeout"), timeout);
    try {
      const value = await work(signal);
      signal.throwIfAborted();
      return value;
    } catch {
      if (signal.aborted) throw new Error(signal.reason === "timeout" ? "等待超时，请重试。" : "操作已取消。");
      throw new Error(failure);
    } finally {
      clearTimeout(timer);
      running.delete(id);
    }
  }
  return {
    methods: {
      cancelOperation({ operationId }) {
        const task = running.get(operationId);
        task?.controller.abort();
        return !!task;
      },
      refreshWatched({ name, operationId }) {
        return run("watch", operationId, 120000, async signal => {
          if (typeof name !== "string" || !(await engine.getWatchlist()).includes(name)) return "removed";
          signal.throwIfAborted();
          if (await engine.refreshPackage(name, { signal }) !== true) throw new Error();
          return "updated";
        }, "关注项刷新失败，数据可能仍为旧值。");
      },
      resolveComparison({ name, selector, operationId }) {
        return run("compare", operationId, 30000, async signal => {
          nameOnly(name);
          const version = await engine.resolveReleaseVersion(name, selector, { signal });
          return { name, version };
        }, "无法解析目标版本，请核对版本、标签或范围以及注册表连接。");
      },
      compareReleases({ name, from, to, operationId }) {
        return run("compare", operationId, 180000, async signal => {
          nameOnly(name);
          if (typeof from !== "string" || typeof to !== "string" || from === to ||
              from.length > 256 || to.length > 256) throw new Error();
          snapshot = undefined;
          // The SDK validates both exact versions before any network request.
          const diff = await engine.comparePackageVersions(name, from, to, { signal });
          signal.throwIfAborted();
          const view = comparisonView(diff, name, from, to);
          snapshot = { id: operationId, before: diff.before, after: diff.after, changes: diff.manifestChanges };
          return view;
        }, "无法完成版本对比，请确认是同一 npm 包的两个不同精确版本，并检查网络。");
      },
      comparisonReport({ operationId, part, page }) {
        if (!snapshot || snapshot.id !== operationId || !["before", "after", "changes"].includes(part) ||
            !Number.isSafeInteger(page) || page < 0) throw new Error("报告已失效，请重新对比。");
        const value = snapshot[part];
        // Cache one formatted section at a time to avoid repeatedly serializing large reports.
        if (snapshot.part !== part) {
          snapshot.text = JSON.stringify(value, null, 2);
          snapshot.part = part;
        }
        const text = snapshot.text, total = Math.ceil(text.length / PAGE);
        if (page >= total) throw new Error("报告页码无效。");
        const offset = n => /[\uDC00-\uDFFF]/.test(text[n * PAGE]) ? n * PAGE - 1 : n * PAGE;
        return { page, total, text: text.slice(offset(page), offset(page + 1)) };
      },
      forgetComparison({ operationId }) {
        if (snapshot?.id === operationId) snapshot = undefined;
      },
    },
    close() {
      for (const { controller } of running.values()) controller.abort();
      snapshot = undefined;
    },
  };
}
