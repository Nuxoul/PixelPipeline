import { defineConfig, externalizeDepsPlugin } from "electron-vite";
import react from "@vitejs/plugin-react";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DIR = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    build: {
      outDir: path.join(DIR, "out", "main"),
      rollupOptions: {
        input: path.join(DIR, "vfx-studio", "electron", "main.ts"),
        output: {
          format: "es",
          entryFileNames: "index.mjs"
        }
      }
    }
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: {
      outDir: path.join(DIR, "out", "preload"),
      rollupOptions: {
        input: path.join(DIR, "vfx-studio", "electron", "preload.ts"),
        output: {
          format: "cjs",
          entryFileNames: "index.cjs"
        }
      }
    }
  },
  renderer: {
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
    build: {
      outDir: path.join(DIR, "out", "renderer"),
      emptyOutDir: true,
      rollupOptions: {
        input: path.join(DIR, "vfx-studio", "ui", "index.html")
      }
    }
  }
});
