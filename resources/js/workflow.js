// Pure decisions shared by history, installation cards and comparison. Only
// application code triggers the operation; a missing target is never a tag.
const workflow = (() => {
  "use strict";
  const text = s => typeof s === "string" && !/[\x00-\x1F\x7F\u200B-\u200F\u2028-\u202E\u2066-\u2069\uFEFF]/u.test(s);
  const nameOK = n => text(n) && n.length <= 214 && /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/.test(n);
  const exact = x => text(x) && x.length <= 256 && /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$/.test(x);
  const types = { auto: "自动识别", npm: "普通 npm 包", "dsh-plugin": "DSH 插件" };
  function target({ packageName, version, origin }) {
    if (origin !== undefined && (!origin || typeof origin.targetKind !== "string" ||
        !Object.hasOwn(types, origin.targetKind))) return null;
    const kind = origin?.targetKind ?? "auto", pin = origin?.pinnedSpec;
    if (origin?.sourceKind === "github") {
      if (version != null || !text(pin) || pin.length > 188 || /\.git#/i.test(pin) ||
          !/^github:[a-z0-9][a-z0-9-]{0,38}\/(?!\.{1,2}#)[a-z0-9._-]{1,100}#[a-f0-9]{40}$/i.test(pin)) return null;
      return { input: pin, source: "github", kind };
    }
    if (!nameOK(packageName) || !exact(version)) return null;
    const input = packageName + "@" + version;
    return !origin || origin.sourceKind === "npm" && pin === input ? { input, source: "npm", kind } : null;
  }
  function pin(result, targetKind) {
    const { packageName, version, sourceKind, pinnedSpec } = result;
    const origin = { sourceKind, pinnedSpec, targetKind };
    return target({ packageName, version: sourceKind === "npm" ? version : undefined, origin }) ? origin : null;
  }
  const validCount = n => Number.isSafeInteger(n) && n >= 0;
  function decision(result, review, busy = false) {
    const { coverage: c, sourceKind, integrityVerified, riskLevel, packageKind, checks, findings } = result;
    const model = review?.report;
    if (riskLevel === "high" || review?.malicious || model?.verdict === "malicious" || c?.severeFindings > 0 ||
        c?.integrityMismatch || integrityVerified === false ||
        Array.isArray(findings) && findings.some(f => f?.severity === "danger") ||
        Array.isArray(checks) && checks.some(x => x?.status === "danger")) return "stop";
    if (!Array.isArray(checks) || !Array.isArray(findings) || checks.some(x => !x) || findings.some(f => !f)) return "missing";
    if (sourceKind === "github") return "manifest";
    if (!pin(result, "auto") || sourceKind !== "npm" || !text(result.inspectedAt) ||
        !Number.isFinite(Date.parse(result.inspectedAt))) return "missing";
    if (!c || c.status === "unavailable") return "retry";
    if (c.status !== "complete" || c.truncated !== false || integrityVerified !== true ||
        !c.filesScanned || c.integrityMismatch !== false || c.skippedText?.length ||
        ![c.filesScanned, c.filesSkipped, c.severeFindings, c.omittedFindings,
          c.startupReviews, c.deferredRuntimePaths].every(validCount)) return "coverage";
    if (busy) return "pending";
    if (review?.error || review?.superseded || review?.unresolved || model && (model.status !== "complete" ||
        model.verdict !== "benign" || model.sourceRequestFailure || model.coverage?.sourceCoverage !== "complete" ||
        !Array.isArray(model.findings) || model.findings.length)) return "review";
    if (c.startupReviews || c.deferredRuntimePaths || c.omittedFindings || riskLevel !== "low" ||
        checks.some(x => x.status !== "pass") ||
        !["source-pin", "lifecycle", "dependency-specs"].every(id => checks.some(x => x.id === id)) ||
        packageKind === "dsh-plugin" && !["bundle-manifest", "patch-file", "peer-version", "host-dependencies"]
          .every(id => checks.some(x => x.id === id)) ||
        findings.length || !Number.isFinite(result.safetyScore) ||
        result.safetyScore < 80 || result.safetyScore > 100) return "review";
    const command = packageKind === "npm" ? "npm install " : packageKind === "dsh-plugin" ? "dsh plugin --profile web add " : null;
    return command && result.safeInstallCommand === command + result.pinnedSpec ? "preview" : "missing";
  }
  return { nameOK, exact, target, pin, types, decision };
})();
