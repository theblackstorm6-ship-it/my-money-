import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
export default defineConfig({
  // Relative paths: the same build works at a domain root (Cloudflare) and in a folder (GitHub Pages).
  base: "./",
  plugins: [react(), tailwind()],
  build: { outDir: process.env.MY_MONEY_BUILD_DIR || "dist" },
});
