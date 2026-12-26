import { cpSync, readFileSync, readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";

const portable = (root, file) => relative(root, file).split(sep).join("/");
const installState = /(?:^|\/)node_modules\/(?:\.modules\.yaml|\.pnpm-workspace-state(?:-v\d+)?\.json|\.package-lock\.json|\.pnpm\/lock\.yaml)$/i;
const localConfig = /(?:^|\/)(?:\.npmrc|\.yarnrc(?:\.yml)?|\.env(?:\.[^/]+)?|\.npm-safe|\.git)(?:\/|$)/i;

// pnpm deploy includes machine-specific install state even in a production-only, hoisted deployment.
export function copyRuntimeCore(deployed, target) {
  cpSync(deployed, target, {
    recursive: true, dereference: true,
    filter(file) {
      const name = portable(deployed, file);
      if (name === "pnpm-lock.yaml" || installState.test(name)) return false;
      if (name === "node_modules/.pnpm") return readdirSync(file).some(entry => entry !== "lock.yaml");
      return true;
    },
  });
}

// Inspect the extracted bytes, including native resources and JSON-escaped Windows paths.
// Report only the relative archive member, never a matched path or configuration value.
export function verifyReleaseContents(root, privateRoots) {
  const paths = new Set();
  for (const value of privateRoots) {
    const base = value.replace(/[\\/]+$/, "");
    if (!base) continue;
    paths.add(base);
    paths.add(base.replaceAll("\\", "\\\\"));
    paths.add(base.replaceAll("\\", "/"));
    paths.add(encodeURI(base.replaceAll("\\", "/")));
  }
  const needles = [...paths].flatMap(value => [Buffer.from(value), Buffer.from(value, "utf16le")]);
  for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
    const file = join(entry.parentPath, entry.name), name = portable(root, file);
    if (installState.test(name) || localConfig.test(name) || name.endsWith("/core/pnpm-lock.yaml"))
      throw new Error("Local configuration or install state in release: " + name);
    if (!entry.isFile()) continue;
    const data = readFileSync(file);
    if (needles.some(needle => data.includes(needle)))
      throw new Error("Machine-specific path in release: " + name);
  }
}
