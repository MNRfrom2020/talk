/**
 * Bundles server/vercel-entry.ts into a single self-contained CommonJS file at
 * api/index.cjs for the Vercel Node.js runtime.
 *
 * Why: the handler in functions/auth/index.ts uses extensionless relative TS
 * imports. Vercel compiles api/*.ts without resolving those imports, and the
 * emitted .js file fails with "Cannot use import statement outside a module"
 * or ERR_MODULE_NOT_FOUND. A prebuilt .cjs bundle avoids both errors.
 *
 * Run: npm run build:api
 */
import { mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outfile = resolve(root, "api/index.cjs");

await mkdir(dirname(outfile), { recursive: true });

await build({
  absWorkingDir: root,
  entryPoints: ["server/vercel-entry.ts"],
  outfile,
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node20",
  // pg-native is an optional native binding; keep it external so pg falls back
  // to pure JavaScript. pg itself stays external (installed by Vercel).
  external: ["pg-native", "pg"],
  logLevel: "info",
});
