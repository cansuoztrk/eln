import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// ADA tamamen istemci tarafında çalışır: sunucu, harici font, CDN veya analitik yok.
export default defineConfig({
  plugins: [react()],
  base: "./",
  build: {
    target: "es2022",
    chunkSizeWarningLimit: 1200,
  },
  server: { port: 5173, strictPort: false },
  preview: { port: 4173, strictPort: true },
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
  },
});
