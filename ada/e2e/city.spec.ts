import { expect, test } from "@playwright/test";
import { dragNetwork, dragRoad, findNeighbourhood, hookState, look, parseMoney, placeWithMouse, selectTile, startNewGame, watchErrors } from "./helpers";

/**
 * Aşama 2 uçtan uca: yaşayan şehir. Yapılar, hat, boru ve yol fareyle, oyuncunun araçlarıyla
 * kurulur. Zaman önce gerçek saatle 1× akar; ay sonuna kadar beklememek için sonra test
 * kancası oyunun kendi sabit adımlarını hızlıca çalıştırır (yalnızca `?test` adresinde vardır).
 * Aşama 3'ten beri işe yol (ya da hat) üzerinden gidilir: mahalle önce yolsuz kurulur, işe
 * ulaşılamadığı görülür, sonra evle türbin arasına yol çekilir.
 */
test("yaşayan şehir: ev, elektrik, su, nüfus, ay sonu, kayıt ve devam", async ({ page }) => {
  test.setTimeout(240_000);
  const errors = watchErrors(page);
  await page.goto("/?test");

  // 1. Yeni oyun (sabit tohum: aynı takımada, tekrarlanabilir test)
  await startNewGame(page, "Yaşayan Şehir", 20_260_101);
  await expect(page.getByTestId("game-name")).toHaveText("Yaşayan Şehir");
  await expect(page.getByTestId("clock-date")).toContainText("1 Ocak 2026");
  await expect(page.getByTestId("population-value")).toHaveText("0");
  // Nüfus yokken mutluluk 100 değil, boş görünür.
  await expect(page.getByTestId("happiness-value")).toHaveText("—");
  expect(parseMoney(await page.getByTestId("money").textContent())).toBe(750_000);

  // Kurarken zaman dursun: duraklat düğmesi
  await page.getByTestId("speed-0").click();
  await expect(page.getByTestId("speed-0")).toHaveAttribute("aria-pressed", "true");

  const { hx, hz } = await findNeighbourhood(page, { road: true });
  await look(page, hx + 3, hz);

  // 2. Ev
  await placeWithMouse(page, "Konut", "house", hx, hz);
  await expect(page.getByTestId("building-count")).toHaveText("1");
  await selectTile(page, hx, hz);
  await expect(page.getByTestId("details-title")).toHaveText("Küçük ev");
  await expect(page.getByTestId("building-power")).toContainText("hiçbir santrale bağlı değil");
  await expect(page.getByTestId("building-water")).toContainText("hiçbir su tesisine bağlı değil");
  await expect(page.getByTestId("building-state")).toContainText("Çalışmıyor");

  // 3. Elektrik santrali (rüzgâr türbini)
  await placeWithMouse(page, "Enerji ve altyapı", "wind_turbine", hx + 5, hz);
  await expect(page.getByTestId("building-count")).toHaveText("2");

  // 4. Elektrik bağlantısı: evle türbin arasına dört kare hat
  const moneyBeforeLine = (await hookState(page)).money;
  await dragNetwork(page, "power", { x: hx + 1, z: hz }, { x: hx + 4, z: hz });
  await expect.poll(async () => (await hookState(page)).powerTiles).toBe(4);
  expect((await hookState(page)).money).toBeLessThan(moneyBeforeLine);
  await selectTile(page, hx, hz);
  await expect(page.getByTestId("building-power")).toContainText("karşılanıyor");
  await expect(page.getByTestId("building-water")).toContainText("hiçbir su tesisine bağlı değil");

  // 5. Su tesisi: türbine bitişik su pompası (elektriğini türbinden alır)
  await placeWithMouse(page, "Enerji ve altyapı", "water_pump", hx + 6, hz);
  await expect(page.getByTestId("building-count")).toHaveText("3");
  await selectTile(page, hx + 6, hz);
  await expect(page.getByTestId("details-title")).toHaveText("Su pompası");
  await expect(page.getByTestId("building-state")).toHaveText("Çalışıyor");

  // 6. Su bağlantısı: aynı karelere boru (yer altında; su katmanında görünür)
  await dragNetwork(page, "water", { x: hx + 1, z: hz }, { x: hx + 4, z: hz });
  await expect.poll(async () => (await hookState(page)).pipeTiles).toBe(4);
  await selectTile(page, hx, hz);
  await expect(page.getByTestId("building-water")).toContainText("karşılanıyor");
  await expect(page.getByTestId("building-state")).toHaveText("Çalışıyor");
  await expect(page.getByTestId("infra-stat")).toHaveAttribute("aria-label", /elektrik tamam, su tamam/);

  // Bilgi katmanı: su katmanı açılır, lejantta bağlı yapılar sayılır
  await page.getByTestId("layers-btn").click();
  await page.getByTestId("layer-water").click();
  await expect(page.getByTestId("legend")).toBeVisible();
  await expect(page.getByTestId("legend")).toContainText("Su");
  await page.keyboard.press("Escape");
  await page.getByTestId("layers-btn").click();
  await page.getByTestId("layer-none").click();
  await expect(page.getByTestId("legend")).toHaveCount(0);

  // 7. 1× hızda gerçek zaman akar; duraklatınca durur
  const t0 = (await hookState(page)).minutes;
  await page.waitForTimeout(1500);
  expect((await hookState(page)).minutes, "duraklatılmışken zaman ilerledi").toBe(t0);
  await page.getByTestId("speed-1").click();
  await expect(page.getByTestId("speed-1")).toHaveAttribute("aria-pressed", "true");
  await expect.poll(async () => (await hookState(page)).minutes, { timeout: 20_000 }).toBeGreaterThan(t0);
  const shownTime = await page.getByTestId("clock-time").textContent();
  await expect.poll(async () => page.getByTestId("clock-time").textContent(), { timeout: 20_000 }).not.toBe(shownTime);

  // 8. Nüfus yerleşir (iki oyun günü), kapasiteyi aşmaz
  await page.evaluate(() => window.__adaTest!.advanceDays(2));
  await expect.poll(async () => (await hookState(page)).population).toBeGreaterThan(0);
  const settled = await hookState(page);
  expect(settled.population).toBeLessThanOrEqual(settled.capacity);
  expect(settled.capacity).toBe(4);
  await expect(page.getByTestId("population-value")).toHaveText(String(settled.population));

  // 9. İş ve mutluluk. Sayılar ile panel aynı anı göstersin diye bu adımda zaman durur.
  await page.getByTestId("speed-0").click();
  const noRoad = await hookState(page);
  expect(noRoad.jobs).toBe(4); // türbin 1 + pompa 3
  expect(noRoad.workforce).toBeGreaterThan(0);
  // Yol yok: kimse işe ulaşamaz ve şehir paneli bunu simülasyonun sayısıyla söyler.
  expect(noRoad.employed).toBe(0);
  expect(noRoad.unreachable).toBe(noRoad.workforce);
  await page.getByTestId("population").click();
  await expect(page.getByTestId("city-panel")).toBeVisible();
  await expect(page.getByTestId("city-population")).toHaveText(`${noRoad.population} / 4`);
  await expect(page.getByTestId("city-employed")).toHaveText("0");
  await expect(page.getByTestId("city-unreachable")).toHaveText(String(noRoad.unreachable));
  await page.keyboard.press("Escape");

  // Evle türbin arasına, hattın ve borunun üstüne şehir yolu: ikisi de yola değer.
  await dragRoad(page, { x: hx + 1, z: hz }, { x: hx + 4, z: hz });
  await expect.poll(async () => (await hookState(page)).roadTiles).toBe(4);
  await page.getByTestId("tool-select").click();
  const withRoad = await hookState(page);
  expect(withRoad.powerTiles).toBe(4);
  expect(withRoad.pipeTiles).toBe(4);
  // İşe yerleştirme saat başı yapılır.
  await page.evaluate(() => window.__adaTest!.advanceHours(1));
  const hired = await hookState(page);
  expect(hired.employed).toBeGreaterThan(0);
  expect(hired.employed).toBeLessThanOrEqual(Math.min(hired.workforce, hired.jobs));
  expect(hired.unreachable).toBe(0);
  await page.getByTestId("population").click();
  await expect(page.getByTestId("city-panel")).toBeVisible();
  await expect(page.getByTestId("city-population")).toHaveText(`${hired.population} / 4`);
  await expect(page.getByTestId("city-employed")).toHaveText(String(hired.employed));
  await expect(page.getByTestId("city-unreachable")).toHaveCount(0);
  const happiness = Number(await page.getByTestId("happiness-value").textContent());
  expect(happiness).toBeGreaterThan(0);
  expect(happiness).toBeLessThanOrEqual(100);
  await expect(page.getByTestId("factors")).toContainText("Elektrik");
  await expect(page.getByTestId("factors")).toContainText("Sağlık");
  await page.keyboard.press("Escape");
  await page.getByTestId("speed-1").click();

  // 10–11. Ay sonu: gelir ve giderler kalem kalem kasaya işlenir
  const beforeMonth = await hookState(page);
  const started = Date.now();
  await page.evaluate(() => window.__adaTest!.advanceToNextMonth());
  const simMs = Date.now() - started;
  const afterMonth = await hookState(page);
  expect(afterMonth.reports).toBe(1);
  const report = afterMonth.lastReport!;
  expect(report.year).toBe(2026);
  expect(report.month).toBe(0);
  expect(report.expense).toBeGreaterThan(0); // bakım + üretim giderleri
  expect(report.income).toBeGreaterThan(0); // nüfus var: konut vergisi
  expect(afterMonth.money).toBe(beforeMonth.money + report.net);
  await expect(page.locator(".toast", { hasText: "Ocak 2026 kapandı" })).toBeVisible();
  await expect(page.getByTestId("clock-date")).toContainText("Şubat 2026");
  // Bir oyun ayının simülasyonu gerçek oyunda ~2,5 saatte işler; burada toplu işlem bile kısa sürmeli.
  expect(simMs, `bir ayın simülasyonu ${simMs} ms sürdü`).toBeLessThan(15_000);

  await page.getByTestId("money").click();
  await expect(page.getByTestId("economy-panel")).toBeVisible();
  await expect(page.getByTestId("last-month")).toHaveText("Geçen ay: Ocak 2026");
  expect(parseMoney(await page.getByTestId("last-income").textContent())).toBe(report.income);
  expect(parseMoney(await page.getByTestId("last-expense").textContent())).toBe(report.expense);
  await page.keyboard.press("Escape");

  // İstatistik penceresi: ekonomi sekmesinde ay raporu, genel sekmede grafikler
  await page.getByTestId("stats-btn").click();
  await page.getByTestId("stats-tab-economy").click();
  await expect(page.getByTestId("reports-table").locator("tbody tr")).toHaveCount(1);
  await page.getByTestId("stats-tab-general").click();
  await expect(page.getByTestId("stats-panel-general").locator("figure.chart svg").first()).toBeVisible();
  await page.keyboard.press("Escape");

  // 12. Kaydet (önce duraklat: kaydedilen an sabit kalsın)
  await page.getByTestId("speed-0").click();
  await page.getByTestId("save-btn").click();
  await expect(page.getByTestId("save-status")).toContainText("Kaydedildi");
  const saved = await hookState(page);
  const savedDate = await page.getByTestId("clock-date").textContent();
  const savedTime = await page.getByTestId("clock-time").textContent();

  // 13. Sayfayı yenile
  await page.reload();
  const cont = page.getByRole("button", { name: /Oyuna devam et/ });
  await expect(cont).toBeVisible({ timeout: 30_000 });
  await expect(cont).toContainText("Yaşayan Şehir");

  // 14. Devam et: durum aynen geri gelir
  await cont.click();
  await expect(page.getByTestId("game-name")).toHaveText("Yaşayan Şehir", { timeout: 30_000 });
  const loaded = await hookState(page);
  expect(loaded.minutes).toBe(saved.minutes);
  expect(loaded.speed).toBe(0);
  expect(loaded.money).toBe(saved.money);
  expect(loaded.population).toBe(saved.population);
  expect(loaded.households).toBe(saved.households);
  expect(loaded.employed).toBe(saved.employed);
  expect(loaded.buildings).toBe(3);
  expect(loaded.powerTiles).toBe(4);
  expect(loaded.pipeTiles).toBe(4);
  expect(loaded.roadTiles).toBe(4);
  expect(loaded.reports).toBe(1);
  expect(loaded.lastReport).toEqual(saved.lastReport);
  expect(loaded.happiness).not.toBeNull();
  expect(loaded.happiness!).toBeCloseTo(saved.happiness!, 6);
  await expect(page.getByTestId("clock-date")).toHaveText(savedDate!);
  await expect(page.getByTestId("clock-time")).toHaveText(savedTime!);
  await expect(page.getByTestId("population-value")).toHaveText(String(saved.population));
  await expect(page.getByTestId("speed-0")).toHaveAttribute("aria-pressed", "true");

  // 15. Oyun kaldığı yerden sürer
  await page.getByTestId("speed-1").click();
  await expect.poll(async () => (await hookState(page)).minutes, { timeout: 20_000 }).toBeGreaterThan(saved.minutes);
  await page.evaluate(() => window.__adaTest!.advanceDays(3));
  const later = await hookState(page);
  expect(later.population).toBeGreaterThan(0);
  expect(later.population).toBeLessThanOrEqual(later.capacity);
  expect(later.buildings).toBe(3);

  expect(errors, errors.join("\n")).toEqual([]);
});
