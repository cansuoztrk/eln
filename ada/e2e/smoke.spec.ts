import { expect, test, type Page } from "@playwright/test";

/**
 * Aşama 1 duman testi: yeni takımada → yapı kur → kaydet → sayfayı yenile → devam et.
 * Konsolda tek bir hata ya da yakalanmamış istisna testi düşürür.
 */

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  return errors;
}

/** "743.809 ₺" → 743809 */
function parseMoney(text: string | null): number {
  return Number((text ?? "").replace(/[^\d-]/g, ""));
}

test("yeni oyun, yapı yerleştirme, kayıt ve devam", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/");

  // Ana menü
  await expect(page.getByRole("button", { name: /Yeni oyun/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Oyuna devam et/ })).toHaveCount(0);
  await page.getByRole("button", { name: /Yeni oyun/ }).click();

  // Yeni takımada penceresi: önizleme hazır olunca başlat
  const start = page.getByTestId("start-game");
  await expect(start).toBeEnabled({ timeout: 30_000 });
  await page.getByLabel("Takımadanın adı").fill("Duman Testi");
  await start.click();

  await expect(page.getByTestId("money")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("game-name")).toHaveText("Duman Testi");
  // İlk oyunda kontroller penceresi açılır (ayrı parça olarak geç yüklenir: açılmasını bekle)
  const help = page.getByRole("dialog");
  await expect(help).toBeVisible({ timeout: 30_000 });
  await expect(help.getByRole("heading", { level: 2 })).toHaveText("Kontroller ve sürüm durumu");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  const before = parseMoney(await page.getByTestId("money").textContent());
  expect(before).toBe(750_000);
  await expect(page.getByTestId("building-count")).toHaveText("0");

  // İnşa menüsü → küçük ev → ekranın ortasına yakın uygun bir yere kur
  await page.getByTestId("tool-buildMenu").click();
  await page.getByTestId("build-house").click();
  const box = (await page.getByTestId("scene").boundingBox())!;
  let placedAt: { x: number; y: number } | null = null;
  for (const [fx, fy] of [
    [0.6, 0.5],
    [0.55, 0.55],
    [0.65, 0.45],
    [0.6, 0.6],
    [0.5, 0.5],
    [0.7, 0.55],
    [0.55, 0.4],
  ]) {
    const x = box.x + box.width * fx;
    const y = box.y + box.height * fy;
    await page.mouse.move(x, y);
    await page.waitForTimeout(150);
    await page.mouse.click(x, y);
    await page.waitForTimeout(250);
    if ((await page.getByTestId("building-count").textContent()) === "1") {
      placedAt = { x, y };
      break;
    }
  }
  expect(placedAt, "ev yerleştirilemedi").not.toBeNull();
  const after = parseMoney(await page.getByTestId("money").textContent());
  expect(after).toBeLessThan(before);
  expect(before - after).toBeGreaterThanOrEqual(6_000);

  // Sağ tık inşa modundan çıkar; yapıya tıklayınca ayrıntılar açılır
  await page.mouse.click(box.x + 20, box.y + box.height - 20, { button: "right" });
  await page.mouse.click(placedAt!.x, placedAt!.y);
  await expect(page.getByTestId("details-title")).toHaveText("Küçük ev");

  // Elle kaydet
  await page.getByTestId("save-btn").click();
  await expect(page.getByTestId("save-status")).toContainText("Kaydedildi");

  // Yenile: ana menüde "Oyuna devam et" görünür ve aynı oyun açılır
  await page.reload();
  const cont = page.getByRole("button", { name: /Oyuna devam et/ });
  await expect(cont).toBeVisible({ timeout: 30_000 });
  await expect(cont).toContainText("Duman Testi");
  await cont.click();
  await expect(page.getByTestId("game-name")).toHaveText("Duman Testi", { timeout: 30_000 });
  await expect(page.getByTestId("building-count")).toHaveText("1");
  expect(parseMoney(await page.getByTestId("money").textContent())).toBe(after);

  // Kamera da kaydedildi: aynı noktadaki yapı yine seçilebilir
  await page.waitForTimeout(500);
  await page.mouse.click(placedAt!.x, placedAt!.y);
  await expect(page.getByTestId("details-title")).toHaveText("Küçük ev");

  // Oyun menüsünden ana menüye dönüş (değişiklik yok: soru sormadan döner)
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.getByTestId("exit-to-menu").click();
  await expect(page.getByRole("button", { name: /Oyuna devam et/ })).toBeVisible({ timeout: 30_000 });

  expect(errors, errors.join("\n")).toEqual([]);
});
