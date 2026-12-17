import { expect, test, type Locator, type Page } from "@playwright/test";
import { buildNeighbourhood, hookState, selectTile, startNewGame, watchErrors } from "./helpers";

/**
 * Görsel yerleşim denetimi: masaüstünde ve telefonda üst çubuk, paneller, bilgi katmanı lejantı
 * ve istatistik penceresi ekrana sığar, birbirinin üstüne binmez ve yatay kaydırma doğurmaz.
 * Her durumun ekran görüntüsü test çıktısına yazılır (göz denetimi için).
 */

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

async function boxOf(loc: Locator, what: string): Promise<Box> {
  await expect(loc, `${what} görünmüyor`).toBeVisible();
  // Paneller açılırken kısa bir kayarak belirme canlandırması oynar (ör. 12 px aşağıdan); kutu
  // durağan yerinde ölçülür. Sonsuz döngülü canlandırmalar beklenmez. Bekleme ve ölçüm tek
  // çağrıdadır: yazılımla çizimde sayfaya her gidiş-dönüş bir kare kadar sürer.
  const b = await loc.evaluate(async (el) => {
    await Promise.all(
      el
        .getAnimations()
        .filter((a) => Number.isFinite(Number(a.effect?.getComputedTiming().endTime ?? Infinity)))
        .map((a) => a.finished.catch(() => undefined)),
    );
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  });
  expect(b.width > 0 && b.height > 0, `${what} kutusu yok`).toBe(true);
  return b;
}

/** Öğe tamamen ekranın içinde. */
async function inViewport(page: Page, loc: Locator, what: string): Promise<Box> {
  const b = await boxOf(loc, what);
  const vp = page.viewportSize()!;
  expect(b.x, `${what} soldan taşıyor`).toBeGreaterThanOrEqual(-0.5);
  expect(b.y, `${what} üstten taşıyor`).toBeGreaterThanOrEqual(-0.5);
  expect(b.x + b.width, `${what} sağdan taşıyor (${b.x + b.width} > ${vp.width})`).toBeLessThanOrEqual(vp.width + 0.5);
  expect(b.y + b.height, `${what} alttan taşıyor (${b.y + b.height} > ${vp.height})`).toBeLessThanOrEqual(vp.height + 0.5);
  return b;
}

/**
 * Öğe gerçekten dokunulabilir: gerekirse kendi kayan kabında görünür kılınır, sonra ortasındaki
 * nokta başka bir arayüz parçasının altında kalmıyor (ör. kaydet/menü düğmeleri, kamera düğmeleri).
 */
async function reachable(loc: Locator, what: string): Promise<void> {
  await expect(loc, `${what} görünmüyor`).toBeVisible();
  const free = await loc.evaluate((el) => {
    el.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return !!hit && el.contains(hit);
  });
  expect(free, `${what} başka bir parçanın altında`).toBe(true);
}

function intersects(a: Box, b: Box): boolean {
  return a.x < b.x + b.width - 0.5 && b.x < a.x + a.width - 0.5 && a.y < b.y + b.height - 0.5 && b.y < a.y + a.height - 0.5;
}

/** Sayfa yatay kaydırılamaz. */
async function noPageOverflow(page: Page): Promise<void> {
  const o = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, w: window.innerWidth }));
  expect(o.sw, "sayfa yatay taşıyor").toBeLessThanOrEqual(o.w);
}

/**
 * Kapsayıcının içinde yatay kaydırma çubuğu çıkmıyor. Telefonda bilerek kaydırılan şeritler
 * (sekmeler, geniş tablolar) `allow` ile hariç tutulur; masaüstünde hiçbiri kaymamalı.
 */
async function noInnerOverflow(loc: Locator, what: string, allow: readonly string[] = []): Promise<void> {
  const bad = await loc.evaluate((root, allow) => {
    const out: string[] = [];
    const all = [root as HTMLElement, ...Array.from(root.querySelectorAll<HTMLElement>("*"))];
    for (const el of all) {
      if (allow.some((sel) => el.matches(sel))) continue;
      const st = getComputedStyle(el);
      if (st.display === "inline" || st.display === "none") continue;
      if (el.scrollWidth > el.clientWidth + 1 && (st.overflowX === "auto" || st.overflowX === "scroll")) {
        out.push(`${el.tagName.toLowerCase()}.${el.className} ${el.scrollWidth}>${el.clientWidth}`);
      }
    }
    return out;
  }, allow);
  expect(bad, `${what} içinde yatay taşma`).toEqual([]);
}

/** Metin kendi kutusuna sığıyor (kırpılmıyor). */
async function notClipped(loc: Locator, what: string): Promise<void> {
  const c = await loc.evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth }));
  expect(c.sw, `${what} kırpılıyor`).toBeLessThanOrEqual(c.cw + 1);
}

async function shot(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: test.info().outputPath(`${name}.png`) });
}

async function checkLayout(page: Page, label: string, viewSize: number, scrollers: readonly string[] = []): Promise<void> {
  // Yazılımla (SwiftShader) çizimde her kare, dolayısıyla sayfaya her gidiş-dönüş yavaştır; 1440×900
  // masaüstünde telefonun yaklaşık üç katı sürer (2026-12-03: ~6,3 ve ~2,2 dk). Sınır yalnızca
  // takılmaya karşıdır.
  test.setTimeout(900_000);
  const errors = watchErrors(page);
  await page.goto("/?test");
  await startNewGame(page, "Yerleşim", 20_260_101);
  await page.getByTestId("speed-0").click();
  const home = await buildNeighbourhood(page, viewSize);
  // Bir ay ve birkaç gün: ay raporu, grafikler ve nüfus oluşsun.
  await page.evaluate(() => window.__adaTest!.advanceDays(40));
  const s = await hookState(page);
  expect(s.population).toBeGreaterThan(0);
  expect(s.reports).toBe(1);
  await expect(page.locator(".toast")).toHaveCount(0, { timeout: 15_000 });

  // Üst çubuk: tarih, saat, hız, para, nüfus, mutluluk, altyapı, katman ve istatistik düğmeleri
  const banner = page.getByRole("banner");
  const top = await inViewport(page, banner, "üst çubuk");
  for (const id of ["clock-date", "clock-time", "speed-0", "speed-1", "speed-2", "speed-3", "money", "population", "happiness", "infra-stat", "transport-stat", "layers-btn", "stats-btn", "save-btn", "game-menu-btn"]) {
    await inViewport(page, page.getByTestId(id), id);
    // Telefonda göstergeler şeridi kayabilir; her biri kaydırınca erişilebilir olmalı.
    await reachable(page.getByTestId(id), id);
  }
  for (const id of ["clock-date", "money", "population-value", "happiness-value"]) await notClipped(page.getByTestId(id), id);
  const nav = page.getByRole("navigation", { name: "Araçlar" });
  const toolbar = await inViewport(page, nav, "araç çubuğu");
  expect(intersects(top, toolbar), "üst çubuk araç çubuğunun üstüne biniyor").toBe(false);
  // Araçların hepsi kaydırmadan görünür (telefonda sekiz araç tek satırda).
  for (const tool of await nav.getByRole("button").all()) {
    const b = await boxOf(tool, "araç düğmesi");
    const name = (await tool.textContent())?.trim() ?? "?";
    expect(b.x >= toolbar.x - 0.5 && b.x + b.width <= toolbar.x + toolbar.width + 0.5, `${name} aracı çubuğa sığmıyor`).toBe(true);
    await notClipped(tool, `${name} aracı`);
  }
  await noPageOverflow(page);
  await shot(page, `${label}-hud`);

  // Paneller
  for (const [button, panel] of [
    ["money", "economy-panel"],
    ["population", "city-panel"],
    ["infra-stat", "infra-panel"],
    ["transport-stat", "transport-panel"],
  ] as const) {
    await page.getByTestId(button).click();
    const p = page.getByTestId(panel);
    await expect(p).toBeVisible();
    // Panel içeriği uzunsa kabı (.panel-pop) dikey kaydırılır: ekrana sığması gereken kap.
    const b = await inViewport(page, page.locator(".panel-pop"), panel);
    expect(intersects(b, toolbar), `${panel} araç çubuğunun üstüne biniyor`).toBe(false);
    const hint = page.locator(".status-line");
    if (await hint.isVisible()) expect(intersects(b, await boxOf(hint, "ipucu şeridi")), `${panel} ipucu şeridinin üstüne biniyor`).toBe(false);
    await noInnerOverflow(p, panel, scrollers);
    await noPageOverflow(page);
    await shot(page, `${label}-${panel}`);
    await page.keyboard.press("Escape");
    await expect(p).toHaveCount(0);
  }

  // Bilgi katmanları: menü ve her katmanın lejantı
  // Şehir (Aşama 2), yol ulaşımı (Aşama 3) ve toplu taşıma (Aşama 3–4) katmanlarının hepsi.
  for (const layer of [
    "power",
    "water",
    "coverage",
    "density",
    "occupancy",
    "happiness",
    "roads",
    "roadLinks",
    "traffic",
    "roadAccess",
    "serviceTime",
    "busLines",
    "ferryLines",
    "tramLines",
    "metroLines",
    "underground",
    "railLines",
    "hsrLines",
    "airRoutes",
    "passengers",
    "hubs",
  ]) {
    await page.getByTestId("layers-btn").click();
    const menu = page.getByTestId("layer-menu");
    await inViewport(page, menu, "katman menüsü");
    if (layer === "power") await shot(page, `${label}-layer-menu`);
    await page.getByTestId(`layer-${layer}`).click();
    if (await menu.isVisible()) await page.keyboard.press("Escape");
    const legend = page.getByTestId("legend");
    const lb = await inViewport(page, legend, `${layer} lejantı`);
    expect(intersects(lb, toolbar), `${layer} lejantı araç çubuğunun üstüne biniyor`).toBe(false);
    expect(intersects(lb, top), `${layer} lejantı üst çubuğun üstüne biniyor`).toBe(false);
    await noInnerOverflow(legend, `${layer} lejantı`);
    if (layer === "power" || layer === "coverage" || layer === "serviceTime" || layer === "passengers") await shot(page, `${label}-layer-${layer}`);
  }
  await page.getByTestId("layers-btn").click();
  await page.getByTestId("layer-none").click();
  await expect(page.getByTestId("legend")).toHaveCount(0);
  if (await page.getByTestId("layer-menu").isVisible()) await page.keyboard.press("Escape");

  // İstatistik penceresi: her sekme ekrana sığar, yatay taşmaz
  await page.getByTestId("stats-btn").click();
  const dialog = page.getByRole("dialog");
  for (const tab of ["general", "economy", "energy", "water", "services", "population", "transport"]) {
    await page.getByTestId(`stats-tab-${tab}`).click();
    const panel = page.getByTestId(`stats-panel-${tab}`);
    await expect(panel).toBeVisible();
    await inViewport(page, dialog, `istatistik penceresi (${tab})`);
    await noInnerOverflow(dialog, `istatistik: ${tab}`, scrollers);
    await noPageOverflow(page);
    // Grafikler kapsayıcısına sığar.
    const panelBox = await boxOf(panel, tab);
    for (const svg of await panel.locator("figure.chart svg").all()) {
      const b = await boxOf(svg, `${tab} grafiği`);
      expect(b.x + b.width, `${tab} grafiği taşıyor`).toBeLessThanOrEqual(panelBox.x + panelBox.width + 0.5);
    }
    await shot(page, `${label}-stats-${tab}`);
  }
  // Ulaşımın alt bölümleri (genel bakış, beş tür, aktarma merkezleri, toplam yolculuk): her biri
  // pencereye sığar. Telefonda bölüm şeridi kayar; seçilen bölümün düğmesi şeridin görünen yerindedir.
  const strip = dialog.getByRole("tablist", { name: "Ulaşım bölümleri" });
  for (const view of ["overview", "tram", "metro", "rail", "highSpeedRail", "air", "hubs", "journeys"]) {
    const chip = page.getByTestId(`transport-view-${view}`);
    await chip.click();
    await expect(chip).toHaveAttribute("aria-selected", "true");
    await expect(page.getByTestId(`transport-view-panel-${view}`)).toBeVisible();
    await inViewport(page, dialog, `istatistik penceresi (ulaşım: ${view})`);
    await noInnerOverflow(dialog, `istatistik: ulaşım ${view}`, scrollers);
    await noPageOverflow(page);
    const sb = await boxOf(strip, "ulaşım bölüm şeridi");
    const cb = await boxOf(chip, `${view} bölüm düğmesi`);
    expect(cb.x >= sb.x - 0.5 && cb.x + cb.width <= sb.x + sb.width + 0.5, `${view} bölüm düğmesi şeridin görünen yerinde değil`).toBe(true);
    if (view === "tram" || view === "air") await shot(page, `${label}-stats-transport-${view}`);
  }
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  // Ayrıntı paneli (telefonda alttan açılır): ekrana sığar, çubuklara binmez ve Kapat düğmesi
  // başka bir parçanın (ör. sağ üstteki kamera düğmeleri) altında kalmaz.
  await selectTile(page, home.hx, home.hz);
  const details = page.getByRole("complementary", { name: "Ayrıntılar" });
  const db = await inViewport(page, details, "ayrıntı paneli");
  expect(intersects(db, toolbar), "ayrıntı paneli araç çubuğunun üstüne biniyor").toBe(false);
  expect(intersects(db, top), "ayrıntı paneli üst çubuğun üstüne biniyor").toBe(false);
  await noInnerOverflow(details, "ayrıntı paneli", scrollers);
  const close = details.getByRole("button", { name: "Kapat" }).first();
  await reachable(close, "ayrıntı panelinin Kapat düğmesi");
  await shot(page, `${label}-details`);

  // Açık bir katman ve ayrıntı paneli birlikte: lejant panelle, çubuklarla çakışmaz. Telefonda açık
  // panel lejantın yerini kaplar; tutamaçla başlığına kadar küçültülünce lejant onun üstüne çıkar.
  if (page.viewportSize()!.width <= 760) {
    await details.getByTestId("details-handle").click();
    await expect(details.getByTestId("details-handle")).toHaveAttribute("aria-expanded", "false");
  }
  await page.getByTestId("layers-btn").click();
  await page.getByTestId("layer-power").click();
  if (await page.getByTestId("layer-menu").isVisible()) await page.getByTestId("layers-btn").click();
  await expect(page.getByTestId("layer-menu")).toHaveCount(0);
  const legend = page.getByTestId("legend");
  const lb = await inViewport(page, legend, "ayrıntı paneli açıkken lejant");
  const sb = await inViewport(page, details, "lejantla birlikte ayrıntı paneli");
  expect(intersects(lb, sb), "lejant ayrıntı panelinin üstüne biniyor").toBe(false);
  expect(intersects(lb, toolbar), "lejant araç çubuğunun üstüne biniyor").toBe(false);
  expect(intersects(sb, toolbar), "ayrıntı paneli araç çubuğunun üstüne biniyor").toBe(false);
  expect(intersects(lb, top), "lejant üst çubuğun üstüne biniyor").toBe(false);
  await reachable(close, "lejantla birlikte Kapat düğmesi");
  await shot(page, `${label}-details-legend`);
  await page.getByTestId("layers-btn").click();
  await page.getByTestId("layer-none").click();
  if (await page.getByTestId("layer-menu").isVisible()) await page.getByTestId("layers-btn").click();
  await expect(legend).toHaveCount(0);
  await close.click();
  await expect(details).toHaveCount(0);

  expect(errors, errors.join("\n")).toEqual([]);
}

test("masaüstü yerleşimi (1440×900)", async ({ page }) => {
  await checkLayout(page, "desktop", 20);
});

test.describe("telefon", () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test("telefon yerleşimi (390×844)", async ({ page }) => {
    // Telefonda sekme şeritleri (ana sekmeler, ulaşım bölümleri) ve geniş tablolar bilerek yatay kaydırılır.
    await checkLayout(page, "mobile", 26, [".tabs", ".subtabs", ".table-wrap"]);
  });
});

test.describe("küçük telefon", () => {
  test.use({ viewport: { width: 360, height: 740 } });
  test("küçük telefon yerleşimi (360×740)", async ({ page }) => {
    // Yaygın küçük Android ekranı: aynı denetimler, daha dar ve daha kısa ekranda.
    await checkLayout(page, "mobile-360", 26, [".tabs", ".subtabs", ".table-wrap"]);
  });
});
