import { defineConfig } from "vite";

// Tauri expects a fixed port and doesn't want Vite to clear its output.
export default defineConfig(({ command }) => ({
  clearScreen: false,
  server: {
    port: 1430,
    strictPort: true,
    watch: { ignored: ["**/src-tauri/**", "**/sidecar/**"] },
  },
  envPrefix: ["VITE_", "TAURI_ENV_"],
  // the test data (src/lib/sample): in the dev server and in builds with FUMEN_SAMPLES=1, never in a release
  define: {
    __SAMPLES__: JSON.stringify(command === "serve" || process.env.FUMEN_SAMPLES === "1"),
  },
  build: {
    target: "es2022",
    sourcemap: false,
    // the main window, the companion window (src/companion.ts), the OBS pages (src/obs) and Linux's render test (src/canvas-test.ts)
    rollupOptions: { input: { main: "index.html", companion: "companion.html", obs: "obs.html", canvasTest: "canvas-test.html" } },
  },
}));
