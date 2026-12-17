import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// ADA tamamen istemci tarafında çalışır: sunucu, harici font, CDN veya analitik yok.
export default defineConfig({
  plugins: [react()],
  base: "./",
  build: {
    target: "es2022",
    chunkSizeWarningLimit: 1200,
    rolldownOptions: {
      output: {
        // Kütüphaneler ayrı parçalar: oyun güncellenince tarayıcı önbelleğindeki three.js ve React
        // yeniden indirilmez; büyük diyaloglar ve sonradan gelen çizimler zaten ayrı parçalardır.
        codeSplitting: {
          groups: [
            { name: "three", test: /node_modules[\\/]three[\\/]/ },
            { name: "react", test: /node_modules[\\/](react|react-dom|scheduler|zustand)[\\/]/ },
          ],
        },
      },
    },
  },
  server: { port: 5173, strictPort: false },
  preview: { port: 4173, strictPort: true },
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
  },
});
