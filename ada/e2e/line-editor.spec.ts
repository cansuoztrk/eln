import { expect, test, type Page } from "@playwright/test";
import { hookState, startNewGame, watchErrors, type LineInfo, type TransportInfo } from "./helpers";
import { frame, mouseInput, touchInput, type Input, type Tile } from "./input";

/**
 * Aşama 4 hat düzenleyicisi (§9) oyuncunun araçlarıyla: düz bir şehir yolu ve kenarında dört otobüs
 * durağı. Hat üç durakla kurulur; tutamaktan sürükleyerek, oklarla, yönü çevirerek ve başa durak
 * ekleyerek yeniden sıralanır, rengi seçilir. Kurulan hat düzenlemede rengini değiştirir, sürüklenerek
 * aşağı sıralanır; kayıt → yenile → devam sonrası aynı sırayı ve rengi taşır. Masaüstünde fare,
 * telefonda gerçek dokunma olayları (sürükleme dahil).
 */

/** `LINE_COLORS` 5 (Pembe) ve 2 (Yeşil), tarayıcının bildirdiği biçimde. */
const PINK = "rgb(232, 90, 122)";
const GREEN = "rgb(127, 209, 106)";

async function transport(page: Page): Promise<TransportInfo> {
  const t = await page.evaluate(() => window.__adaTest!.transport());
  expect(t, "ulaşım özeti yok").not.toBeNull();
  return t!;
}

async function draftStops(page: Page): Promise<number[] | null> {
  return page.evaluate(() => window.__adaTest!.lineDraft()?.stops ?? null);
}

async function shot(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: test.info().outputPath(`${name}.png`) });
}

async function scenario(page: Page, input: Input, label: string): Promise<void> {
  test.setTimeout(600_000);
  const errors = watchErrors(page);
  const details = page.getByRole("complementary", { name: "Ayrıntılar" });
  const closeDetails = async () => {
    if (await details.isVisible()) await input.press(details.getByRole("button", { name: "Kapat" }).first());
    await expect(details).toHaveCount(0);
  };
  const rows = page.getByRole("list", { name: "Duraklar" }).locator("li[data-stop]");

  /** Bir durağı tutamağından tutup başka bir satırın üst (yukarı) ya da alt (aşağı) kenarına sürükler. */
  const dragRow = async (from: number, to: number) => {
    const grip = page.getByTestId(`line-grip-${from}`);
    await grip.scrollIntoViewIfNeeded();
    const g = (await grip.boundingBox())!;
    const t = (await page.getByTestId(`line-stop-${to}`).boundingBox())!;
    const a = { x: g.x + g.width / 2, y: g.y + g.height / 2 };
    await input.drag(a, { x: a.x, y: to < from ? t.y + t.height * 0.2 : t.y + t.height * 0.8 });
  };

  await page.goto("/?test");
  await startNewGame(page, "Hat Düzeni", 2026);
  await input.press(page.getByTestId("speed-0"));

  // ── 1. Yer: kameraya en yakın düz şerit; 13 kare yol, kuzey kenarında dört durak yeri (ağaçsız, düz).
  const strip = await page.evaluate(() => {
    const t = window.__adaTest!;
    const cam = t.cameraTile()!;
    const L = 13;
    const stopAt = [1, 4, 8, 11];
    for (let r = 0; r <= 40; r++) {
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
          const x0 = cam.x + dx;
          const z = cam.z + dz;
          let ok = true;
          for (let i = 0; i < L && ok; i++) if (t.roadProblem(x0 + i, z) || t.roadProblem(x0 + i, z - 1)) ok = false;
          if (!ok) continue;
          if (
            !stopAt.every((i) => {
              const p = t.placement("house", x0 + i, z - 1);
              return p.ok && p.trees === 0 && p.earthwork < 2_500 && p.x === x0 + i && p.z === z - 1;
            })
          )
            continue;
          return { x0, z, L, stops: stopAt.map((i) => ({ x: x0 + i, z: z - 1 })) };
        }
      }
    }
    return null;
  });
  expect(strip, "otobüs yolu için düz şerit bulunamadı").not.toBeNull();
  const { x0, z, L, stops } = strip!;

  // ── 2. Yol aracıyla şehir yolu.
  await input.press(page.getByTestId("tool-road"));
  await input.press(page.getByTestId("road-mode-build"));
  await input.press(page.getByTestId("road-type-street"));
  const roads = (await hookState(page)).roadTiles;
  const [ra, rb] = await frame(page, input, [
    { x: x0, z },
    { x: x0 + L - 1, z },
  ]);
  await input.drag(ra, rb);
  await expect.poll(async () => (await hookState(page)).roadTiles, { message: "yol kurulamadı" }).toBe(roads + L);

  // ── 3. Dört otobüs durağı (inşa menüsünden; telefonda dokun + "Kur").
  await input.press(page.getByTestId("tool-buildMenu"));
  await input.press(page.getByRole("tab", { name: "Ulaşım" }));
  await input.press(page.getByTestId("build-bus_stop"));
  const ids: number[] = [];
  for (const s of stops) {
    const n = (await hookState(page)).buildings;
    const [p] = await frame(page, input, [s]);
    await input.tap(p);
    if (input.touch) {
      const ok = page.getByRole("group", { name: "Yerleştirme" }).getByRole("button", { name: "Kur" });
      await expect(ok, "durak için yer onayı").toBeEnabled();
      await input.press(ok);
    }
    await expect.poll(async () => (await hookState(page)).buildings, { message: "durak kurulamadı" }).toBe(n + 1);
    ids.push(await page.evaluate(({ x, z }) => window.__adaTest!.buildingAt(x, z), s));
  }
  await input.press(page.getByTestId("tool-select"));
  const [A, B, C, D] = ids;
  expect(new Set(ids).size, "dört ayrı durak").toBe(4);

  // ── 4. Hat aracı: üç durak sırayla.
  await input.press(page.getByTestId("transport-stat"));
  await expect(page.getByTestId("transport-panel")).toBeVisible();
  await input.press(page.getByTestId("new-bus-line"));
  await expect(page.getByTestId("line-mode-bus")).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("line-name").fill("Sahil Hattı");
  for (let k = 0; k < 3; k++) {
    const [p] = await frame(page, input, [stops[k] as Tile]);
    await input.tap(p);
    await expect(rows, `${k + 1}. durak seçilemedi`).toHaveCount(k + 1);
  }
  expect(await draftStops(page)).toEqual([A, B, C]);

  // ── 5. Hat rengi: Pembe (durak numaraları ve haritadaki taslak bu renkle).
  await input.press(page.getByTestId("line-color-5"));
  await expect(page.getByTestId("line-color-5")).toHaveAttribute("aria-pressed", "true");
  expect((await page.evaluate(() => window.__adaTest!.lineDraft()))!.color).toBe(5);
  await expect(page.getByTestId("line-stop-0").locator(".stop-num")).toHaveCSS("background-color", PINK);

  // ── 6. Sürükleyerek: 3. durak tutamaktan en üste → C, A, B.
  await dragRow(2, 0);
  await expect.poll(() => draftStops(page), { message: "sürükleme sırayı değiştirmedi" }).toEqual([C, A, B]);
  await shot(page, `${label}-1-surukle`);

  // ── 7. Oklarla: 1. durak bir aşağı (A, C, B), 3. durak bir yukarı (A, B, C).
  await input.press(page.getByTestId("line-down-0"));
  await expect.poll(() => draftStops(page)).toEqual([A, C, B]);
  await input.press(page.getByTestId("line-up-2"));
  await expect.poll(() => draftStops(page)).toEqual([A, B, C]);
  await expect(page.getByTestId("line-up-0")).toBeDisabled();
  await expect(page.getByTestId("line-down-2")).toBeDisabled();

  // ── 8. Yönü çevir: ilk durak son, son durak ilk → C, B, A.
  await input.press(page.getByTestId("line-reverse"));
  await expect.poll(() => draftStops(page)).toEqual([C, B, A]);

  // ── 9. Başa durak ekle: haritada seçilen D yeni ilk durak → D, C, B, A.
  await input.press(page.getByTestId("line-insert-start"));
  await expect(page.getByTestId("line-insert-slot")).toBeVisible();
  expect((await page.evaluate(() => window.__adaTest!.lineDraft()))!.insert).toEqual({ at: 0, added: 0 });
  const [pd] = await frame(page, input, [stops[3] as Tile]);
  await input.tap(pd);
  await expect.poll(() => draftStops(page), { message: "başa eklenmedi" }).toEqual([D, C, B, A]);
  await input.press(page.getByTestId("line-insert-slot").getByRole("button", { name: "Bitti" }));
  await expect(page.getByTestId("line-insert-slot")).toHaveCount(0);
  await expect(rows).toHaveCount(4);
  await shot(page, `${label}-2-taslak`);

  // ── 10. Kur: hat bu sırayla ve renkle çalışır.
  await expect(page.getByTestId("line-preview")).toBeVisible();
  await expect(page.getByTestId("line-commit")).toBeEnabled();
  await input.press(page.getByTestId("line-commit"));
  await expect(page.getByTestId("line-details")).toBeVisible();
  const made = (await transport(page)).lines.find((l) => l.name === "Sahil Hattı") as LineInfo;
  expect(made, "hat kurulmadı").toBeTruthy();
  expect(made.stopIds).toEqual([D, C, B, A]);
  expect(made.color).toBe(5);
  expect(made.ok, made.problems.join(" ")).toBe(true);

  // ── 11. Düzenle: renk Yeşil, ilk durak sürüklenerek en alta → C, B, A, D.
  await input.press(page.getByTestId("line-edit"));
  await expect(page.getByTestId("line-color-5")).toHaveAttribute("aria-pressed", "true");
  expect((await page.evaluate(() => window.__adaTest!.lineDraft()))!.editing).toBe(made.id);
  await input.press(page.getByTestId("line-color-2"));
  await expect(page.getByTestId("line-stop-0").locator(".stop-num")).toHaveCSS("background-color", GREEN);
  await dragRow(0, 3);
  await expect.poll(() => draftStops(page), { message: "aşağı sürükleme sırayı değiştirmedi" }).toEqual([C, B, A, D]);
  await input.press(page.getByTestId("line-commit"));
  await expect(page.getByTestId("line-details")).toBeVisible();
  const edited = (await transport(page)).lines.find((l) => l.id === made.id)!;
  expect(edited.stopIds).toEqual([C, B, A, D]);
  expect(edited.color).toBe(2);
  expect(edited.ok, edited.problems.join(" ")).toBe(true);
  await shot(page, `${label}-3-duzenlendi`);

  // ── 12. Kaydet → yenile → devam: sıra ve renk korunur.
  await closeDetails();
  await input.press(page.getByTestId("save-btn"));
  await expect(page.getByTestId("save-status")).toContainText("Kaydedildi");
  await page.reload();
  const cont = page.getByRole("button", { name: /Oyuna devam et/ });
  await expect(cont).toBeVisible({ timeout: 30_000 });
  await input.press(cont);
  await expect(page.getByTestId("game-name")).toHaveText("Hat Düzeni", { timeout: 30_000 });
  const back = (await transport(page)).lines.find((l) => l.id === made.id)!;
  expect(back.stopIds).toEqual([C, B, A, D]);
  expect(back.color).toBe(2);
  expect(back.ok).toBe(true);

  expect(errors, errors.join("\n")).toEqual([]);
}

test("hat düzenleyicisi: sürükleyerek ve oklarla sıralama, yön, başa ekleme, renk, kayıt (masaüstü)", async ({ page }) => {
  await scenario(page, mouseInput(page), "desktop");
});

test.describe("telefon", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test("hat düzenleyicisi: aynı senaryo dokunmayla (390×844)", async ({ page }) => {
    await scenario(page, await touchInput(page), "mobile");
  });
});
