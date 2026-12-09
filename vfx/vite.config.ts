import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const STUDIO_PORT = process.env.PORT || "4180";

export default defineConfig({
  root: path.join(DIR, "vfx-studio", "ui"),
  base: "./",
  plugins: [react()],
  resolve: {
    alias: {
      "@sdk": path.join(DIR, "vfx-studio", "sdk"),
      "@host": path.join(DIR, "vfx-studio", "host"),
      "@ui": path.join(DIR, "vfx-studio", "ui", "src")
    }
  },
  worker: {
    format: "es"
  },
  server: {
    port: 5173,
    proxy: {
      "/api": `http://127.0.0.1:${STUDIO_PORT}`,
      "/sdk": `http://127.0.0.1:${STUDIO_PORT}`
    }
  },
  build: {
    outDir: path.join(DIR, "vfx-studio", "ui-dist"),
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: { external: [/^\/pp-shared\//] }, // PixelPipeline: files of the pixel workbench, handed out by the server
    target: "esnext"
  }
});
