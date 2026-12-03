import { expect, test, type Locator, type Page } from "@playwright/test";
import { hookState, startNewGame, watchErrors, type HookState, type LineVehicle, type TownPlan, type TownSegment, type TownSpot, type TransportInfo, type VehicleInfo } from "./helpers";

/**
 * Aşama 3 uçtan uca: ulaşım, trafik ve bağlantılı şehir. Aynı senaryo masaüstünde fareyle,
 * telefonda gerçek dokunma olaylarıyla (dokun, tek parmakla sürükle, "Kur" onayı) oynanır.
 *
 * Yerleşim yeri test kancasının planlayıcısından gelir: kıyıda düz bir şerit bulur ve bütün
 * adımları (yapılar, yollar, şebeke, iki hattın çözümü) oyunun bir kopyasında sırayla dener.
 * Asıl oyunda her şey oyuncunun araçlarıyla, arayüzden kurulur. Zaman önce gerçek saatle akar;
 * uzun aralıklar için kanca oyunun kendi 10 dakikalık adımlarını çalıştırır (yalnızca `?test`).
 */

interface Pt {
  x: number;
  y: number;
}

interface Tile {
  x: number;
  z: number;
}

/** Oyuncunun girişi: masaüstünde fare, telefonda dokunma. */
interface Input {
  touch: boolean;
  /** En küçük görüş (dünya birimi): telefonda kareler parmakla seçilebilecek kadar büyük kalır. */
  minView: number;
  tap(p: Pt): Promise<void>;
  drag(a: Pt, b: Pt): Promise<void>;
  press(l: Locator): Promise<void>;
}

function mouseInput(page: Page): Input {
  return {
    touch: false,
    minView: 16,
    async tap(p) {
      await page.mouse.move(p.x, p.y, { steps: 3 });
      await page.waitForTimeout(120);
      await page.mouse.click(p.x, p.y);
    },
    async drag(a, b) {
      await page.mouse.move(a.x, a.y, { steps: 3 });
      await page.waitForTimeout(120);
      await page.mouse.down();
      await page.mouse.move(b.x, b.y, { steps: 14 });
      await page.waitForTimeout(150);
      await page.mouse.up();
    },
    press: (l) => l.click(),
  };
}

/** Dokunma: dokun Playwright'ın dokunmatik ekranıyla, sürükleme Chromium'un dokunma olaylarıyla (CDP). */
async function touchInput(page: Page): Promise<Input> {
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", p?: Pt) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: p ? [{ x: Math.round(p.x), y: Math.round(p.y), id: 1 }] : [] });
  return {
    touch: true,
    minView: 12,
    tap: (p) => page.touchscreen.tap(p.x, p.y),
    async drag(a, b) {
      await touch("touchStart", a);
      const n = 14;
      for (let i = 1; i <= n; i++) {
        await touch("touchMove", { x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n });
        await page.waitForTimeout(16);
      }
      await page.waitForTimeout(150);
      await touch("touchEnd");
    },
    press: (l) => l.tap(),
  };
}

/**
 * Kareleri sahnenin hiçbir arayüz parçasının örtmediği en büyük dikdörtgenine sığdırır: kamerayı
 * ortalar, gerekirse uzaklaştırır. Karelerin sayfadaki yerlerini döndürür. Telefonda açık panel
 * ekranın yarısını kapladığı için her dokunuştan hemen önce çağrılır.
 */
async function frame(page: Page, input: Input, tiles: Tile[]): Promise<Pt[]> {
  const res = await page.evaluate(
    ({ tiles, minView }) => {
      const t = window.__adaTest!;
      const scene = document.querySelector<HTMLElement>("[data-testid=scene]")!.getBoundingClientRect();
      const onScene = (x: number, y: number) => {
        const el = document.elementFromPoint(x, y);
        return !!el && !!el.closest("[data-testid=scene]");
      };
      // 1. Örtülmeyen en büyük dikdörtgen: ızgara örneklemesi ve histogram yöntemi.
      const step = scene.width < 700 ? 8 : 16;
      const cols = Math.floor(scene.width / step);
      const rows = Math.floor(scene.height / step);
      const h = new Array<number>(cols).fill(0);
      let best = { area: 0, c0: 0, c1: -1, r0: 0, r1: -1 };
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) h[c] = onScene(scene.left + (c + 0.5) * step, scene.top + (r + 0.5) * step) ? h[c] + 1 : 0;
        const stack: { c: number; h: number }[] = [];
        for (let c = 0; c <= cols; c++) {
          const hc = c < cols ? h[c] : 0;
          let start = c;
          while (stack.length && stack[stack.length - 1].h >= hc) {
            const top = stack.pop()!;
            const area = top.h * (c - top.c);
            if (area > best.area) best = { area, c0: top.c, c1: c - 1, r0: r - top.h + 1, r1: r };
            start = top.c;
          }
          stack.push({ c: start, h: hc });
        }
      }
      const pad = 20;
      const rect = {
        x0: scene.left + best.c0 * step + pad,
        y0: scene.top + best.r0 * step + pad,
        x1: scene.left + (best.c1 + 1) * step - pad,
        y1: scene.top + (best.r1 + 1) * step - pad,
      };
      if (rect.x1 - rect.x0 < 60 || rect.y1 - rect.y0 < 60) return { error: `sahnenin boş kısmı çok küçük: ${JSON.stringify(rect)}` };
      // 2. Kamera: karelerin kutusu dikdörtgenin ortasına, sığmıyorsa uzaklaş.
      const screen = () =>
        tiles.map((p) => {
          const s = t.tileToScreen(p.x, p.z)!;
          return { x: scene.left + s.x, y: scene.top + s.y };
        });
      let cx = tiles.reduce((a, p) => a + p.x + 0.5, 0) / tiles.length;
      let cz = tiles.reduce((a, p) => a + p.z + 0.5, 0) / tiles.length;
      let v = minView;
      const rcx = (rect.x0 + rect.x1) / 2;
      const rcy = (rect.y0 + rect.y1) / 2;
      for (let i = 0; i < 14; i++) {
        t.look(cx, cz, v);
        const pts = screen();
        const xs = pts.map((p) => p.x);
        const ys = pts.map((p) => p.y);
        const bx0 = Math.min(...xs);
        const bx1 = Math.max(...xs);
        const by0 = Math.min(...ys);
        const by1 = Math.max(...ys);
        const need = Math.max((bx1 - bx0) / (rect.x1 - rect.x0), (by1 - by0) / (rect.y1 - rect.y0));
        if (need > 0.85) {
          v *= need / 0.75;
          continue;
        }
        const dx = rcx - (bx0 + bx1) / 2;
        const dy = rcy - (by0 + by1) / 2;
        if (Math.abs(dx) < 3 && Math.abs(dy) < 3) break;
        // Hedefi dünyada (ex, ez) kaydırmak noktaları ekranda −J·(ex, ez) kaydırır.
        const o = tiles[0];
        const s0 = t.tileToScreen(o.x, o.z)!;
        const sx = t.tileToScreen(o.x + 8, o.z)!;
        const sz = t.tileToScreen(o.x, o.z + 8)!;
        const a = (sx.x - s0.x) / 8;
        const b = (sz.x - s0.x) / 8;
        const c = (sx.y - s0.y) / 8;
        const d = (sz.y - s0.y) / 8;
        const det = a * d - b * c;
        if (Math.abs(det) < 1e-6) break;
        cx += -(d * dx - b * dy) / det;
        cz += -(-c * dx + a * dy) / det;
      }
      const pts = screen();
      const bad = pts.filter((p) => p.x < rect.x0 - pad / 2 || p.x > rect.x1 + pad / 2 || p.y < rect.y0 - pad / 2 || p.y > rect.y1 + pad / 2 || !onScene(p.x, p.y));
      return { pts, bad: bad.length, rect, v };
    },
    { tiles, minView: input.minView },
  );
  expect(res.error, res.error).toBeUndefined();
  expect(res.bad, `kareler sahnenin boş kısmına sığmadı: ${JSON.stringify({ tiles, res })}`).toBe(0);
  // Kare çizilsin (seçim ve önizleme bir sonraki karede görünür).
  await page.waitForTimeout(250);
  return res.pts!;
}

const at = (s: TownSpot): Tile => ({ x: s.cx, z: s.cz });

async function transport(page: Page): Promise<TransportInfo> {
  const t = await page.evaluate(() => window.__adaTest!.transport());
  expect(t, "ulaşım özeti yok").not.toBeNull();
  return t!;
}

async function vehicles(page: Page): Promise<VehicleInfo> {
  const v = await page.evaluate(() => window.__adaTest!.vehicles());
  expect(v, "araç katmanı yok").not.toBeNull();
  return v!;
}

/** Duraklatılmış oyunda saati bir sonraki hh:mm'ye ilerletir (oyunun kendi adımlarıyla). */
async function advanceTo(page: Page, hour: number, minute = 0): Promise<void> {
  const now = (await hookState(page)).minutes % 1440;
  let delta = hour * 60 + minute - now;
  if (delta <= 0) delta += 1440;
  await page.evaluate((h) => window.__adaTest!.advanceHours(h), delta / 60);
}

const fmt = (n: number) => new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 }).format(Math.round(n));

async function shot(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: test.info().outputPath(`${name}.png`) });
}

async function scenario(page: Page, input: Input, label: string): Promise<void> {
  // Yazılımla (SwiftShader) çizimde her kare ve ekran görüntüsü yavaştır.
  test.setTimeout(900_000);
  const errors = watchErrors(page);
  const details = page.getByRole("complementary", { name: "Ayrıntılar" });
  // Telefon genişliği (arayüzün CSS sınırıyla aynı): ayrıntı paneli alttan açılır.
  const narrow = page.viewportSize()!.width <= 760;

  const closeDetails = async () => {
    if (await details.isVisible()) await input.press(details.getByRole("button", { name: "Kapat" }).first());
    await expect(details).toHaveCount(0);
  };

  /** İnşa menüsünden yapı seçer ve verilen yerlere kurar (telefonda dokun + "Kur"). */
  const build = async (category: string, defId: string, spots: TownSpot[]) => {
    await closeDetails();
    await input.press(page.getByTestId("tool-buildMenu"));
    await input.press(page.getByRole("tab", { name: category }));
    await input.press(page.getByTestId(`build-${defId}`));
    for (const s of spots) {
      const n = (await hookState(page)).buildings;
      const [p] = await frame(page, input, [at(s)]);
      await input.tap(p);
      if (input.touch) {
        const bar = page.getByRole("group", { name: "Yerleştirme" });
        const ok = bar.getByRole("button", { name: "Kur" });
        await expect(ok, `${defId} için yer onayı`).toBeEnabled();
        await input.press(ok);
      }
      await expect.poll(async () => (await hookState(page)).buildings, { message: `${defId} kurulamadı` }).toBe(n + 1);
    }
    await input.press(page.getByTestId("tool-select"));
  };

  /** Seç aracıyla bir kareye dokunur (yapı ya da yol ayrıntısı açılır). */
  const inspect = async (tile: Tile) => {
    await closeDetails();
    await input.press(page.getByTestId("tool-select"));
    const [p] = await frame(page, input, [tile]);
    await input.tap(p);
    await expect(details).toBeVisible();
  };

  /** Yol aracıyla şehir yolu çizer. */
  const drawRoad = async (seg: TownSegment) => {
    await closeDetails();
    await input.press(page.getByTestId("tool-road"));
    await input.press(page.getByTestId("road-mode-build"));
    await input.press(page.getByTestId("road-type-street"));
    const [a, b] = await frame(page, input, [
      { x: seg.ax, z: seg.az },
      { x: seg.bx, z: seg.bz },
    ]);
    await input.drag(a, b);
  };

  const drawNetwork = async (kind: "power" | "water", seg: TownSegment) => {
    await closeDetails();
    await input.press(page.getByTestId("tool-network"));
    await input.press(page.getByTestId(`network-${kind}`));
    const [a, b] = await frame(page, input, [
      { x: seg.ax, z: seg.az },
      { x: seg.bx, z: seg.bz },
    ]);
    await input.drag(a, b);
  };

  /** Ulaşım panelinden hat aracını açar ve durakları sırayla seçer. */
  const drawLine = async (mode: "bus" | "ferry", stops: TownSpot[], name: string) => {
    await closeDetails();
    await input.press(page.getByTestId("transport-stat"));
    await expect(page.getByTestId("transport-panel")).toBeVisible();
    await input.press(page.getByTestId(mode === "bus" ? "new-bus-line" : "new-ferry-line"));
    await expect(page.getByTestId(`line-mode-${mode}`)).toHaveAttribute("aria-pressed", "true");
    await page.getByTestId("line-name").fill(name);
    for (let k = 0; k < stops.length; k++) {
      const [p] = await frame(page, input, [at(stops[k])]);
      await input.tap(p);
      await expect(page.getByRole("list", { name: "Duraklar" }).locator("li"), `${k + 1}. durak seçilemedi`).toHaveCount(k + 1);
    }
    await expect(page.getByTestId("line-preview")).toBeVisible();
    await expect(page.getByTestId("line-commit")).toBeEnabled();
    await input.press(page.getByTestId("line-commit"));
    await expect(page.getByTestId("line-details")).toBeVisible();
  };

  /** Hat aracı bir süre izlenir: konumu değişmeli (oyun 1× hızda akarken). */
  const watchMoving = async (kind: "bus" | "ferry"): Promise<LineVehicle> => {
    const pick = async () => (await vehicles(page)).lines.filter((l) => l.kind === kind);
    await expect.poll(async () => (await pick()).length, { message: `${kind} görünmüyor`, timeout: 20_000 }).toBeGreaterThan(0);
    let last = await pick();
    let moved: LineVehicle | null = null;
    await expect
      .poll(
        async () => {
          await page.waitForTimeout(700);
          const now = await pick();
          for (const v of now) {
            const prev = last.find((p) => p.line === v.line);
            if (prev && Math.hypot(v.x - prev.x, v.z - prev.z) > 0.05) moved = v;
          }
          last = now;
          return moved !== null;
        },
        { message: `${kind} hareket etmiyor`, timeout: 60_000, intervals: [0] },
      )
      .toBe(true);
    return moved!;
  };

  await page.goto("/?test");

  // ── 1. Yeni oyun (sabit tohum; "Rahat": hastane ve iki terminal bütçeye sığsın)
  await startNewGame(page, "Bağlantılı Şehir", 42, "Rahat");
  await input.press(page.getByTestId("speed-0"));
  await expect(page.getByTestId("speed-0")).toHaveAttribute("aria-pressed", "true");
  const plan = (await page.evaluate(() => window.__adaTest!.planTransportTown())) as TownPlan | null;
  expect(plan, "kıyıda senaryoya uygun yer bulunamadı").not.toBeNull();
  const P = plan!;

  // ── 2. Birkaç konut, enerji ve su
  await build("Konut", "house", P.houses);
  await build("Enerji ve altyapı", "wind_turbine", [P.turbine]);
  await build("Enerji ve altyapı", "water_pump", [P.pump]);

  // ── 3. Bir iş merkezi: henüz yol yok
  await build("Ticaret", "office", [P.office]);
  await inspect(at(P.office));
  await expect(page.getByTestId("details-title")).toHaveText("Ofis binası");
  await expect(page.getByTestId("building-road")).toHaveText("Yok");
  await closeDetails();

  // ── 4. Yol ağı: kıyı boyunca şehir yolu
  const mainLen = Math.abs(P.road.bx - P.road.ax) + Math.abs(P.road.bz - P.road.az) + 1;
  await drawRoad(P.road);
  await expect.poll(async () => (await hookState(page)).roadTiles, { message: "ana yol çizilmedi" }).toBe(mainLen);
  await inspect(at(P.houses[0]));
  await expect(page.getByTestId("building-road")).toHaveText("Var");

  // ── 5. Yol bağlantıları: ofise T kavşaklı bağlantı yolu, yol boyunca elektrik hattı ve su borusu
  const connLen = Math.abs(P.connector.bx - P.connector.ax) + Math.abs(P.connector.bz - P.connector.az);
  await drawRoad(P.connector);
  await expect.poll(async () => (await hookState(page)).roadTiles, { message: "bağlantı yolu çizilmedi" }).toBe(mainLen + connLen);
  await drawNetwork("power", P.road);
  await expect.poll(async () => (await hookState(page)).powerTiles).toBe(mainLen);
  await drawNetwork("water", P.road);
  await expect.poll(async () => (await hookState(page)).pipeTiles).toBe(mainLen);
  await input.press(page.getByTestId("tool-select"));
  await inspect(at(P.office));
  await expect(page.getByTestId("building-road")).toHaveText("Var");
  await expect(page.getByTestId("building-power")).toContainText("karşılanıyor");
  await expect(page.getByTestId("building-water")).toContainText("karşılanıyor");
  await closeDetails();
  const roads = (await hookState(page)).roadTypes;
  expect(roads).toEqual({ 1: mainLen + connLen });

  // ── 6. İşe gidiş rotaları: zaman akar, nüfus yerleşir, yolculuklar yol ağında hesaplanır
  const t0 = (await hookState(page)).minutes;
  await input.press(page.getByTestId("speed-1"));
  await expect.poll(async () => (await hookState(page)).minutes, { timeout: 20_000 }).toBeGreaterThan(t0);
  await input.press(page.getByTestId("speed-0"));
  await page.evaluate(() => window.__adaTest!.advanceDays(2));
  const lived = await hookState(page);
  expect(lived.population).toBeGreaterThan(0);
  expect(lived.employed).toBeGreaterThan(0);
  let tr = await transport(page);
  expect(tr.commuteTrips, "işe gidiş yolculuğu yok").toBeGreaterThan(0);
  expect(tr.trips).toBeGreaterThanOrEqual(tr.commuteTrips);
  expect(tr.unreachable, "yol ağıyla ulaşılamayan yolculuk var").toBe(0);
  expect(tr.avgMinutes).toBeGreaterThan(0);
  await input.press(page.getByTestId("transport-stat"));
  await expect(page.getByTestId("transport-panel")).toBeVisible();
  await expect(page.getByTestId("transport-trips")).toHaveText(fmt(tr.trips));
  await expect(page.getByTestId("transport-vehicle-trips")).toHaveText(fmt(tr.vehicleTrips));
  await input.press(page.getByTestId("transport-stat"));
  await expect(page.getByTestId("transport-panel")).toHaveCount(0);

  // ── 7. Yola bağlı hastane
  await build("Kamu", "hospital", [P.hospital]);
  await page.evaluate(() => window.__adaTest!.advanceHours(1));
  await inspect(at(P.hospital));
  await expect(page.getByTestId("details-title")).toHaveText("Hastane");
  await expect(page.getByTestId("building-road")).toHaveText("Var");
  await expect(page.getByTestId("building-state")).toHaveText("Çalışıyor");

  // ── 8. Hizmet erişimi: hastane yol üzerinden süre sınırı içinde üç konuta ulaşıyor
  tr = await transport(page);
  const hospital = tr.services.find((s) => s.defId === "hospital");
  expect(hospital, "hastane hizmet listesinde yok").toBeTruthy();
  expect(hospital!.homes).toBe(P.houses.length);
  await expect(page.getByTestId("service-reach")).toHaveText(String(P.houses.length));
  await input.press(page.getByTestId("service-reach-show"));
  await expect(page.getByTestId("service-reach-show")).toHaveAttribute("aria-pressed", "true");
  // Telefonda alttan açılan panel başlığına kadar küçülür: harita ve lejant görünür.
  if (narrow) await expect(page.getByTestId("details-handle")).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByTestId("legend")).toBeVisible();
  await shot(page, `${label}-08-hizmet`);
  await closeDetails();

  // ── 9. Trafik: sabah zirvesi (07.00–08.00) yolda araç var; yol ayrıntısı ve trafik katmanı
  await advanceTo(page, 7, 20);
  tr = await transport(page);
  expect(tr.hour).toBe(7);
  expect(tr.flow, "sabah zirvesinde yolda araç yok").toBeGreaterThan(0);
  expect(tr.vehicleKm).toBeGreaterThan(0);
  const midRoad = { x: Math.round((P.road.ax + P.road.bx) / 2), z: Math.round((P.road.az + P.road.bz) / 2) };
  // Bağlantı yolunun kavşağından ofis tarafına değil, ana yolun evlere yakın kesimine bakılır.
  const homeRoad = { x: P.road.ax + Math.sign(P.road.bx - P.road.ax) * 3, z: P.road.az + Math.sign(P.road.bz - P.road.az) * 3 };
  await inspect(homeRoad);
  await expect(page.getByTestId("road-details")).toBeVisible();
  await expect(page.getByTestId("road-traffic")).toContainText("araç/sa");
  // Yol ayrıntısındaki düğme trafik katmanını açar (telefonda panel küçülür, lejant görünür).
  await input.press(page.getByTestId("road-traffic-layer"));
  await expect(page.getByTestId("road-traffic-layer")).toHaveAttribute("aria-pressed", "true");
  if (narrow) await expect(page.getByTestId("details-handle")).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByTestId("legend")).toBeVisible();
  await expect(page.getByTestId("legend")).toContainText("Trafik");
  await closeDetails();
  await input.press(page.getByTestId("transport-stat"));
  await expect(page.getByTestId("transport-flow")).toHaveText(`${fmt(tr.flow)} araç/sa`);
  await input.press(page.getByTestId("transport-stat"));
  await expect(page.getByTestId("legend")).toBeVisible();
  await frame(page, input, [{ x: P.road.ax, z: P.road.az }, { x: P.road.bx, z: P.road.bz }, midRoad]);
  await shot(page, `${label}-09-trafik`);
  await input.press(page.getByTestId("layers-btn"));
  await input.press(page.getByTestId("layer-none"));
  if (await page.getByTestId("layer-menu").isVisible()) await input.press(page.getByTestId("layers-btn"));
  await expect(page.getByTestId("legend")).toHaveCount(0);

  // ── 10. Otobüs durakları (yolun kıyı tarafında)
  await build("Ulaşım", "bus_stop", P.stops);
  await inspect(at(P.stops[0]));
  await expect(page.getByTestId("details-title")).toHaveText("Otobüs durağı");
  await expect(page.getByTestId("building-road")).toHaveText("Var");
  await closeDetails();

  // ── 11. Otobüs hattı: iki durak, gidiş-dönüş
  await drawLine("bus", P.stops, "Kıyı hattı");
  tr = await transport(page);
  expect(tr.lines).toHaveLength(1);
  const bus = tr.lines[0];
  expect(bus.mode).toBe("bus");
  expect(bus.ok, bus.problems.join(", ")).toBe(true);
  expect(bus.stops).toBe(2);
  expect(bus.vehicles).toBeGreaterThan(0);
  await expect(page.getByTestId("details-title")).toHaveText("Kıyı hattı");
  await expect(page.getByTestId("line-vehicles")).toContainText(String(bus.vehicles));

  // ── 12. Otobüs hareket ediyor (seferler 06.00–23.00; şimdi sabah)
  await input.press(page.getByTestId("speed-1"));
  const movingBus = await watchMoving("bus");
  await input.press(page.getByTestId("speed-0"));
  await frame(page, input, [{ x: Math.floor(movingBus.x), z: Math.floor(movingBus.z) }]);
  await shot(page, `${label}-12-otobus`);
  await closeDetails();

  // ── 13. İki terminal arasında feribot hattı
  await build("Ulaşım", "ferry_terminal", P.terminals);
  await inspect(at(P.terminals[0]));
  await expect(page.getByTestId("details-title")).toHaveText("Feribot terminali");
  await expect(page.getByTestId("building-road")).toHaveText("Var");
  await expect(page.getByTestId("building-state")).not.toContainText("Çalışmıyor");
  await closeDetails();
  await drawLine("ferry", P.terminals, "Körfez feribotu");
  tr = await transport(page);
  expect(tr.lines).toHaveLength(2);
  const ferry = tr.lines.find((l) => l.mode === "ferry")!;
  expect(ferry.ok, ferry.problems.join(", ")).toBe(true);
  expect(ferry.vehicles).toBeGreaterThan(0);

  // ── 14. Feribot denizde hareket ediyor
  await input.press(page.getByTestId("speed-1"));
  const movingFerry = await watchMoving("ferry");
  await input.press(page.getByTestId("speed-0"));
  expect(await page.evaluate(([x, z]) => window.__adaTest!.isWater(x, z), [Math.floor(movingFerry.x), Math.floor(movingFerry.z)] as const), "feribot karada").toBe(true);
  await closeDetails();
  await frame(page, input, [{ x: Math.floor(movingFerry.x), z: Math.floor(movingFerry.z) }, at(P.terminals[0]), at(P.terminals[1])]);
  await shot(page, `${label}-14-feribot`);

  // ── 15. Trafik ve yolcu istatistikleri: gün sonu kaydı, istatistik penceresi, hat ayrıntısı
  await advanceTo(page, 0, 10);
  tr = await transport(page);
  expect(tr.history, "gün sonu trafik kaydı yok").toBeGreaterThan(0);
  expect(tr.lastDay).not.toBeNull();
  for (const l of tr.lines) {
    expect(l.lastDay, `${l.mode} hattının dünkü kaydı yok`).not.toBeNull();
    expect(l.lastDay!.cost).toBeGreaterThan(0);
  }
  await input.press(page.getByTestId("stats-btn"));
  await input.press(page.getByTestId("stats-tab-transport"));
  const panel = page.getByTestId("stats-panel-transport");
  await expect(panel).toBeVisible();
  await expect(panel.locator(".stat-tile", { hasText: "Günlük kişi yolculuğu" })).toContainText(fmt(tr.trips));
  const rows = page.getByTestId("stats-lines").locator("tbody tr");
  await expect(rows).toHaveCount(2);
  for (const l of tr.lines) {
    const row = rows.filter({ hasText: l.mode === "bus" ? "Kıyı hattı" : "Körfez feribotu" });
    await expect(row.locator("td").nth(1)).toHaveText(fmt(l.lastDay!.carried));
  }
  await expect(panel.locator("figure.chart svg").first()).toBeVisible();
  await shot(page, `${label}-15-istatistik`);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await input.press(page.getByTestId("transport-stat"));
  await input.press(page.getByTestId(`line-row-${bus.id}`));
  await expect(page.getByTestId("line-day")).toBeVisible();
  await expect(page.getByTestId("line-riders")).toHaveText(fmt(tr.lines[0].lastDay!.riders));

  // ── 16. Kaydet
  await closeDetails();
  await page.evaluate(() => window.__adaTest!.advanceHours(8));
  const saved: HookState = await hookState(page);
  const savedTr = await transport(page);
  await input.press(page.getByTestId("save-btn"));
  await expect(page.getByTestId("save-status")).toContainText("Kaydedildi");

  // ── 17. Sayfayı yenile
  await page.reload();
  const cont = page.getByRole("button", { name: /Oyuna devam et/ });
  await expect(cont).toBeVisible({ timeout: 30_000 });
  await expect(cont).toContainText("Bağlantılı Şehir");

  // ── 18. Devam et
  await input.press(cont);
  await expect(page.getByTestId("game-name")).toHaveText("Bağlantılı Şehir", { timeout: 30_000 });

  // ── 19. Ulaşım ağları ve şehir verileri korunmuş
  const loaded = await hookState(page);
  for (const k of ["minutes", "money", "population", "households", "employed", "buildings", "powerTiles", "pipeTiles", "roadTiles", "bridgeTiles", "reports"] as const) {
    expect(loaded[k], k).toBe(saved[k]);
  }
  expect(loaded.roadTypes).toEqual(saved.roadTypes);
  expect(loaded.speed).toBe(0);
  const back = await transport(page);
  expect(back.lines).toEqual(savedTr.lines);
  expect(back.services).toEqual(savedTr.services);
  expect(back.history).toBe(savedTr.history);
  expect(back.lastDay).toEqual(savedTr.lastDay);
  expect(back.trips).toBeCloseTo(savedTr.trips, 6);
  expect(back.flow).toBeCloseTo(savedTr.flow, 6);
  await input.press(page.getByTestId("transport-stat"));
  await expect(page.getByTestId(`line-row-${bus.id}`)).toBeVisible();
  await expect(page.getByTestId(`line-row-${ferry.id}`)).toBeVisible();
  await input.press(page.getByTestId("transport-stat"));
  // Oyun kaldığı yerden sürer: hatlar yeniden işler.
  await input.press(page.getByTestId("speed-1"));
  await watchMoving("bus");
  await input.press(page.getByTestId("speed-0"));
  await shot(page, `${label}-19-devam`);

  expect(errors, errors.join("\n")).toEqual([]);
}

test("ulaşım: yol ağı, rotalar, hizmet erişimi, trafik, otobüs, feribot, kayıt ve devam (masaüstü)", async ({ page }) => {
  await scenario(page, mouseInput(page), "desktop");
});

test.describe("telefon", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test("ulaşım: aynı senaryo dokunmayla (390×844)", async ({ page }) => {
    await scenario(page, await touchInput(page), "mobile");
  });
});
