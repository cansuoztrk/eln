import { defineConfig, devices } from "@playwright/test";

const PORT = 4173;

/**
 * Uçtan uca duman testi: üretim derlemesine karşı çalışır.
 *   npm run build && npm run test:e2e
 * WebGL, başsız Chromium'da SwiftShader (yazılım) ile çizilir.
 */
export default defineConfig({
  testDir: "e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 120_000,
  reporter: [["list"]],
  outputDir: "test-results",
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    locale: "tr-TR",
    trace: "off",
    // Bir düğme başka bir parçanın altında kalırsa tıklama/dokunma, testin uzun süre sınırına (raylı
    // senaryoda 45 dk) kadar beklemesin; nedeni ("… intercepts pointer events") hemen yazılsın.
    actionTimeout: 60_000,
    launchOptions: { args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader", "--ignore-gpu-blocklist"] },
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } }],
  webServer: {
    command: `npx vite preview --port ${PORT} --host 127.0.0.1`,
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
