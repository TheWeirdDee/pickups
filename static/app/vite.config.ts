import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => ({
  base: "./",
  plugins: [react()],
  server: { fs: { allow: ["../.."] } },
  build: { outDir: mode === "harness" ? "dist-harness" : "dist", chunkSizeWarningLimit: 2000 },
}));
