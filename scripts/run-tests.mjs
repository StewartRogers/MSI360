import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

/**
 * Bundles TypeScript test files to temporary JavaScript files, then executes
 * them with Node's built-in test runner.
 *
 * The app is browser-oriented, but most logic tests run in Node. esbuild bridges
 * that gap without introducing a separate test framework.
 */
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const testDir = join(root, "tests");
const outDir = join(root, "tmp", "automated-tests");

if (!existsSync(testDir)) {
  console.error(`No test directory found at ${testDir}`);
  process.exit(1);
}

const entryPoints = collectTestFiles(testDir);

if (!entryPoints.length) {
  console.error("No automated test files found.");
  process.exit(1);
}

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

await build({
  entryPoints,
  bundle: true,
  platform: "node",
  target: "node20",
  format: "esm",
  outdir: outDir,
  sourcemap: "inline",
  define: {
    // Vite's import.meta.env does not exist under Node: define every flag the
    // bundled source reads, or the lookup throws instead of reading "unset".
    "import.meta.env.VITE_GEMINI_ENABLED": "undefined",
    "__MSI360_TEST_GEMINI_TIMEOUT_MS__": "8000",
    "__MSI360_TEST_EMAIL_TIMEOUT_MS__": "8000"
  },
  logLevel: "silent"
});

const builtFiles = collectBuiltFiles(outDir);
const result = spawnSync(process.execPath, ["--test", ...builtFiles], {
  cwd: root,
  stdio: "inherit"
});

if (result.error) throw result.error;
process.exit(result.status ?? 1);

/**
 * Recursively collects TypeScript test entry points.
 */
function collectTestFiles(dir) {
  return readdirSync(dir).flatMap((item) => {
    const fullPath = join(dir, item);
    if (statSync(fullPath).isDirectory()) return collectTestFiles(fullPath);
    return item.endsWith(".test.ts") ? [fullPath] : [];
  });
}

/**
 * Recursively collects bundled JavaScript files emitted by esbuild.
 */
function collectBuiltFiles(dir) {
  return readdirSync(dir).flatMap((item) => {
    const fullPath = join(dir, item);
    if (statSync(fullPath).isDirectory()) return collectBuiltFiles(fullPath);
    return item.endsWith(".js") ? [fullPath] : [];
  });
}
