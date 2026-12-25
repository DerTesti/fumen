/* classic.mjs: builds the design from before 1.6 into dist, next to the new one (classic/README.md).
 *
 *   node scripts/classic.mjs           part of `npm run build`, after vite
 *   node scripts/classic.mjs --check   only the types */
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const work = join(root, ".classic");
rmSync(work, { recursive: true, force: true });
mkdirSync(work);
// without the tests: they run on src
cpSync(join(root, "src"), join(work, "src"), { recursive: true, filter: (from) => !from.endsWith(".test.ts") });
cpSync(join(root, "classic", "src"), join(work, "src"), { recursive: true });
const page = (from, to, script) => writeFileSync(join(work, to), readFileSync(join(root, from), "utf8").replace(/\/src\/[\w-]+\.ts/, script));
page("index.html", "classic.html", "/src/main.ts");
// (for tools/browser-preview, which serves the whole project)
page("index.html", "preview.html", "/.classic/src/main.ts");
page("companion.html", "classic-companion.html", "/src/companion.ts");

// only what its two pages reach: the rest of src is made for the new design
writeFileSync(join(work, "tsconfig.json"), JSON.stringify({ extends: "../tsconfig.json", include: [], files: ["src/main.ts", "src/companion.ts"] }));
const types = spawnSync(`npx tsc --noEmit -p "${join(work, "tsconfig.json")}"`, { cwd: root, stdio: "inherit", shell: true });
if (types.status !== 0) process.exit(types.status ?? 1);
if (process.argv.includes("--check")) process.exit(0);

await build({
  root: work,
  configFile: false,
  clearScreen: false,
  // the fonts come with the new design's build
  publicDir: false,
  envPrefix: ["VITE_", "TAURI_ENV_"],
  define: { __SAMPLES__: "false" },
  build: {
    outDir: join(root, "dist"),
    emptyOutDir: false,
    target: "es2022",
    sourcemap: false,
    chunkSizeWarningLimit: 2000,
    rollupOptions: { input: { classic: join(work, "classic.html"), "classic-companion": join(work, "classic-companion.html") } },
  },
});
