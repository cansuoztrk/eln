import { expect, type Page } from "@playwright/test";
import { frame, mouseInput } from "./input";

/**
 * Oyunun `?test` adresinde kurduğu kanca (src/session/testHook.ts). Uçtan uca testler ayrı bir
 * TypeScript projesinde derlendiği için yalnızca kullanılan kısmı burada yazılıdır.
 */
interface Placement {
  ok: boolean;
  x: number;
  z: number;
  earthwork: number;
  trees: number;
  reason: string | null;
}

interface AdaTestHook {
  advanceHours(hours: number): void;
  advanceDays(days: number): void;
  advanceToNextMonth(): void;
  tileToScreen(x: number, z: number): { x: number; y: number; visible: boolean } | null;
  placement(defId: string, cx: number, cz: number): Placement;
  tryPlacements(list: { defId: string; cx: number; cz: number }[]): Placement[];
  networkProblem(kind: "power" | "water", x: number, z: number): string | null;
  roadProblem(x: number, z: number): string | null;
  buildingAt(x: number, z: number): number;
  cameraTile(): { x: number; z: number } | null;
  look(x: number, z: number, viewSize?: number): void;
  state(): Record<string, unknown> | null;
  transport(): TransportInfo | null;
  lineDraft(): LineDraftInfo | null;
  vehicles(): VehicleInfo | null;
  night(): number;
  planTransportTown(): TownPlan | null;
  isWater(x: number, z: number): boolean;
  trains(): TrainInfo | null;
  aircraft(): AircraftInfo | null;
  planRailTown(): RailTownPlan | null;
  buildingInfo(id: number): BuildingInfo | null;
  flights(): FlightInfo[];
  seekAircraft(minute: number): boolean;
  accounts(): AccountsInfo | null;
}

/** Hat aracındaki taslak (kancanın `lineDraft()`'ı). */
export interface LineDraftInfo {
  mode: string;
  /** Durakların yapı kimlikleri, sırayla. */
  stops: number[];
  loop: boolean;
  /** Taslağın rengi (`LINE_COLORS` dizini). */
  color: number;
  insert: { at: number; added: number } | null;
  editing: number | null;
}

/** Dünyanın sayımları (kancanın `state()` alanlarıyla aynı). */
export interface WorldCounts {
  buildings: number;
  roadTiles: number;
  powerTiles: number;
  pipeTiles: number;
  /** Ray türünün anahtarı → kare. */
  trackTiles: Record<string, number>;
}

export type LineMode = "bus" | "ferry" | "tram" | "metro" | "rail" | "highSpeedRail" | "air";
export type RailMode = "tram" | "metro" | "rail" | "highSpeedRail";

/** Aşama 4 senaryosunun bir adımı (src/session/railTownPlan.ts); `after`: adımdan sonra dünyanın sayımları. */
export type RailTownAction = (
  | { kind: "build"; key: string; defId: string; name: string; tab: string; x: number; z: number; w: number; d: number; rot: number; cx: number; cz: number; turn: number | null }
  | { kind: "road"; key: string; ax: number; az: number; bx: number; bz: number; tiles: number }
  | { kind: "network"; key: string; net: "power" | "water"; ax: number; az: number; bx: number; bz: number; tiles: number }
  | { kind: "track"; key: string; track: string; tab: string; ax: number; az: number; bx: number; bz: number; tiles: number }
  | {
      kind: "line";
      key: string;
      name: string;
      mode: LineMode;
      stops: { key: string; cx: number; cz: number }[];
      vehicles: number;
      headway: number | null;
      aircraft: string | null;
      virtual: string | null;
    }
) & { after: WorldCounts };

export interface RailTownPlan {
  frame: { ox: number; oz: number; ux: number; uz: number; vx: number; vz: number };
  actions: RailTownAction[];
  town: { x: number; z: number };
  airport: { x: number; z: number };
}

export interface BuildingInfo {
  id: number;
  defId: string;
  x: number;
  z: number;
  w: number;
  d: number;
  rot: number;
  active: boolean;
}

/** Bugünün uçuş tarifesi (gün başından dakika). */
export interface FlightInfo {
  no: string;
  line: number;
  out: boolean;
  dep: number;
  takeoff: number;
  landing: number;
  arr: number;
  virtual: string;
}

export interface AccountsInfo {
  soFar: Record<string, number>;
  last: { year: number; month: number; income: number; expense: number; account: Record<string, number> } | null;
  labels: Record<string, string>;
}

export interface TrainInfo {
  trains: number;
  byMode: Record<RailMode, number>;
  sample: { line: number; mode: RailMode; x: number; z: number; moving: boolean; leg: number }[];
  drawn: number;
  labels: number;
  updateMs: number;
  underground: boolean;
}

export interface AircraftInfo {
  planes: number;
  drawn: number;
  ground: number;
  air: number;
  minute: number;
  window: [number, number];
  updateMs: number;
  sample: { line: number; aircraft: string; x: number; y: number; z: number; ground: boolean; flight: string }[];
}

export interface TownSpot {
  cx: number;
  cz: number;
}

export interface TownSegment {
  ax: number;
  az: number;
  bx: number;
  bz: number;
}

/** Ulaşım senaryosu için kancanın bulduğu kıyı yerleşimi (src/session/townPlan.ts). */
export interface TownPlan {
  houses: TownSpot[];
  turbine: TownSpot;
  pump: TownSpot;
  office: TownSpot;
  hospital: TownSpot;
  stops: TownSpot[];
  terminals: TownSpot[];
  road: TownSegment;
  connector: TownSegment;
  center: { x: number; z: number };
}

export interface LineInfo {
  id: number;
  mode: LineMode;
  name: string;
  stops: number;
  /** Durakların yapı kimlikleri, hattaki sırayla. */
  stopIds: number[];
  loop: boolean;
  /** Hat rengi (`LINE_COLORS` dizini). */
  color: number;
  ok: boolean;
  /** Çalışan araç (gündüz). */
  vehicles: number;
  /** Satın alınmış araç (raylı ve uçuş hattı). */
  owned: number;
  headway: number;
  firstHour: number;
  lastHour: number;
  nightHeadway: number;
  cycle: number;
  problems: string[];
  warnings: string[];
  lastDay: { riders: number; carried: number; unserved: number; revenue: number; cost: number } | null;
}

export interface TransportInfo {
  hour: number;
  /** Toplu taşıma yolculukları (tek yön): aktarmalı ve birden çok türlü pay, ana türe göre dağılım. */
  journeys: { transit: number; transferShare: number; multimodalShare: number; mainModes: { mode: string; trips: number }[] };
  lines: LineInfo[];
  trips: number;
  byMode: { walk: number; car: number; taxi: number; transit: number };
  avgMinutes: number;
  vehicleTrips: number;
  flow: number;
  vehicleKm: number;
  congested: number;
  unreachable: number;
  commuteTrips: number;
  services: { id: number; defId: string; homes: number }[];
  history: number;
  lastDay: Record<string, number> | null;
}

export interface LineVehicle {
  line: number;
  kind: "bus" | "ferry";
  x: number;
  z: number;
  moving: boolean;
  leg: number;
  fill: number;
}

export interface VehicleInfo {
  road: number;
  byKind: Record<string, number>;
  spawned: number;
  lines: LineVehicle[];
  sample: { kind: string; x: number; z: number; v: number }[];
  drawn: number;
  beams: number;
}

declare global {
  interface Window {
    __adaTest?: AdaTestHook;
  }
}

/** Konsolda hata ya da yakalanmamış istisna olursa testler bunu sonunda denetler. */
export function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  return errors;
}

/** "743.809 ₺" → 743809, "−1.200 ₺" → -1200 */
export function parseMoney(text: string | null): number {
  const t = (text ?? "").replace(/−/g, "-");
  return Number(t.replace(/[^\d-]/g, ""));
}

export interface HookState {
  minutes: number;
  speed: number;
  money: number;
  population: number;
  capacity: number;
  employed: number;
  workforce: number;
  /** İşsiz olup yol ya da hatla hiçbir çalışan iş yerine ulaşamayan çalışanlar. */
  unreachable: number;
  happiness: number | null;
  powerUse: number;
  waterUse: number;
  reports: number;
  lastReport: { year: number; month: number; income: number; expense: number; net: number; money: number } | null;
  households: number;
  jobs: number;
  buildings: number;
  powerTiles: number;
  pipeTiles: number;
  roadTiles: number;
  roadTypes: Record<string, number>;
  bridgeTiles: number;
  trackTiles: Record<string, number>;
  /** Toplam inşaat ve satın alma harcaması (Yaratıcı modda da kaydedilir). */
  spent: number;
  buildRot: number;
  layer: string;
}

export async function hookState(page: Page): Promise<HookState> {
  const s = await page.evaluate(() => window.__adaTest?.state() ?? null);
  expect(s, "test kancası yok: adres ?test içermeli").not.toBeNull();
  return s as unknown as HookState;
}

/**
 * Ana menüden yeni bir oyun kurar; ilk oyunda açılan kontroller penceresini kapatır. Tohum
 * verilirse harita her koşuda aynıdır (test tekrarlanabilir olsun diye). Zorluk adı verilirse
 * ("Rahat", "Dengeli", …) o seçilir; verilmezse oyunun varsayılanı kalır.
 */
export async function startNewGame(page: Page, name: string, seed?: number, difficulty?: string): Promise<void> {
  await expect(page.getByRole("button", { name: /Yeni oyun/ })).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: /Yeni oyun/ }).click();
  const start = page.getByTestId("start-game");
  await expect(start).toBeEnabled({ timeout: 30_000 });
  await page.getByLabel("Takımadanın adı").fill(name);
  if (seed !== undefined) {
    await page.getByLabel("Harita tohumu").fill(String(seed));
    await expect(start).toBeEnabled({ timeout: 30_000 });
  }
  if (difficulty !== undefined) {
    const choice = page.getByRole("button", { name: new RegExp(`^${difficulty}`) });
    await choice.click();
    await expect(choice).toHaveAttribute("aria-pressed", "true");
  }
  // İlk yeni oyunda kontroller penceresi kendiliğinden açılır (`helpSeen` bayrağı); pencere ayrı bir
  // parça olarak geç yüklendiği için açıldığını beklemeden "pencere yok" denetimi erken geçerdi.
  const helpPending = await page.evaluate(() => {
    try {
      return localStorage.getItem("ada.flag.helpSeen") !== "1";
    } catch {
      return false;
    }
  });
  await start.click();
  await expect(page.getByTestId("money")).toBeVisible({ timeout: 30_000 });
  if (helpPending) {
    await expect(page.getByRole("dialog")).toBeVisible({ timeout: 30_000 });
    await page.keyboard.press("Escape");
  } else {
    const dialog = page.getByRole("dialog");
    if (await dialog.isVisible()) await page.keyboard.press("Escape");
  }
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

/**
 * Küçük bir mahalle için yer arar (kameraya en yakın): ev (hx,hz), aynı satırda dört kare
 * hat/boru, rüzgâr türbini (hx+5,hz) ve türbine bitişik su pompası (hx+6..hx+7). Bütün
 * yerleşimler inşa aracının kendi denetiminden geçer; hafriyat küçük olmalı ve ağaç kesilmemeli.
 * Türbin ile pompa zemin köşelerini paylaştığı için üçü son olarak oyunun bir kopyasında sırayla
 * kurulup denenir (önce kurulan yapının tabanı kilitlenir; sonraki ona uymalı). `road` ile o dört
 * kareye yol da kurulabilmeli (yol aracının kare denetimi).
 */
export async function findNeighbourhood(page: Page, { road = false } = {}): Promise<{ hx: number; hz: number }> {
  const spot = await page.evaluate((road) => {
    const t = window.__adaTest!;
    const cam = t.cameraTile()!;
    // Üretilmiş arazide her yerleşim biraz düzleme ister; küçük hafriyat kabul, ağaç kesimi yok.
    const flatAt = (id: string, cx: number, cz: number) => {
      const p = t.placement(id, cx, cz);
      return p.ok && p.earthwork < 2_500 && p.trees === 0 && p.x === cx && p.z === cz;
    };
    for (let r = 0; r <= 40; r++) {
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
          const hx = cam.x + dx;
          const hz = cam.z + dz;
          if (!flatAt("house", hx, hz)) continue;
          let lineOk = true;
          for (let i = 1; i <= 4; i++) {
            if (t.networkProblem("power", hx + i, hz) || t.networkProblem("water", hx + i, hz) || t.buildingAt(hx + i, hz)) lineOk = false;
            if (road && t.roadProblem(hx + i, hz)) lineOk = false;
          }
          if (!lineOk) continue;
          if (!flatAt("wind_turbine", hx + 5, hz)) continue;
          if (!flatAt("water_pump", hx + 6, hz)) continue;
          const plan = [
            { defId: "house", cx: hx, cz: hz },
            { defId: "wind_turbine", cx: hx + 5, cz: hz },
            { defId: "water_pump", cx: hx + 6, cz: hz },
          ];
          const tried = t.tryPlacements(plan);
          const fine = tried.length === plan.length && tried.every((p, k) => p.ok && p.earthwork < 2_500 && p.trees === 0 && p.x === plan[k].cx && p.z === plan[k].cz);
          if (!fine) continue;
          return { hx, hz };
        }
      }
    }
    return null;
  }, road);
  expect(spot, "başlangıç adasında mahalle için düz yer bulunamadı").not.toBeNull();
  return spot!;
}

/** Kamerayı bir kareye getirir ve yakınlaştırır. */
export async function look(page: Page, x: number, z: number, viewSize = 20): Promise<void> {
  await page.evaluate(([x, z, v]) => window.__adaTest!.look(x, z, v), [x, z, viewSize] as const);
  await page.waitForTimeout(400);
}

/** Karenin ekrandaki yeri (sayfa koordinatı). Nokta bir arayüz parçasının altında kalmamalı. */
export async function tilePoint(page: Page, x: number, z: number): Promise<{ x: number; y: number }> {
  const p = await page.evaluate(([x, z]) => window.__adaTest!.tileToScreen(x, z), [x, z] as const);
  expect(p?.visible, `kare ${x},${z} ekranda değil`).toBe(true);
  const box = (await page.getByTestId("scene").boundingBox())!;
  const at = { x: box.x + p!.x, y: box.y + p!.y };
  const onMap = await page.evaluate(({ x, y }) => {
    const el = document.elementFromPoint(x, y);
    return !!el && !!el.closest("[data-testid=scene]");
  }, at);
  expect(onMap, `kare ${x},${z} bir arayüz parçasının altında`).toBe(true);
  return at;
}

/** İnşa menüsünden bir yapı seçip kareye fareyle kurar. */
export async function placeWithMouse(page: Page, category: string, defId: string, cx: number, cz: number): Promise<void> {
  const before = (await hookState(page)).buildings;
  await page.getByTestId("tool-buildMenu").click();
  await page.getByRole("tab", { name: category }).click();
  await page.getByTestId(`build-${defId}`).click();
  const p = await tilePoint(page, cx, cz);
  await page.mouse.move(p.x, p.y, { steps: 4 });
  await page.waitForTimeout(200);
  await page.mouse.click(p.x, p.y);
  await expect.poll(async () => (await hookState(page)).buildings, { message: `${defId} kurulamadı` }).toBe(before + 1);
  // Sağ tık inşa modundan çıkar.
  await page.mouse.click(p.x, p.y, { button: "right" });
}

/** Şebeke aracıyla iki kare arasında sürükleyerek hat ya da boru döşer. */
export async function dragNetwork(page: Page, kind: "power" | "water", a: { x: number; z: number }, b: { x: number; z: number }): Promise<void> {
  await page.getByTestId("tool-network").click();
  await page.getByTestId(`network-${kind}`).click();
  await dragTiles(page, a, b);
}

/** Yol aracıyla iki kare arasında sürükleyerek şehir yolu çizer. */
export async function dragRoad(page: Page, a: { x: number; z: number }, b: { x: number; z: number }): Promise<void> {
  await page.getByTestId("tool-road").click();
  await page.getByTestId("road-mode-build").click();
  await page.getByTestId("road-type-street").click();
  await dragTiles(page, a, b);
}

/** Kare ekranda ve hiçbir arayüz parçasının altında değil mi. */
async function onFreeScene(page: Page, t: { x: number; z: number }): Promise<boolean> {
  return page.evaluate(([x, z]) => {
    const p = window.__adaTest!.tileToScreen(x, z);
    if (!p?.visible) return false;
    const box = document.querySelector("[data-testid=scene]")!.getBoundingClientRect();
    const el = document.elementFromPoint(box.left + p.x, box.top + p.y);
    return !!el && !!el.closest("[data-testid=scene]");
  }, [t.x, t.z] as const);
}

/**
 * Seçili araçla bir kareden ötekine fareyle sürükler. Aracın paneli uçlardan birini örtüyorsa (küçük
 * telefonda panel kameranın baktığı yere uzanır) kamera önce iki ucu sahnenin boş kısmına sığdırır;
 * oyuncu da haritayı kaydırıp görünen kısımda çizer.
 */
async function dragTiles(page: Page, a: { x: number; z: number }, b: { x: number; z: number }): Promise<void> {
  if (!(await onFreeScene(page, a)) || !(await onFreeScene(page, b))) await frame(page, mouseInput(page), [a, b]);
  const p0 = await tilePoint(page, a.x, a.z);
  const p1 = await tilePoint(page, b.x, b.z);
  await page.mouse.move(p0.x, p0.y, { steps: 3 });
  await page.waitForTimeout(150);
  await page.mouse.down();
  await page.mouse.move(p1.x, p1.y, { steps: 12 });
  await page.waitForTimeout(150);
  await page.mouse.up();
}

/** Seç aracıyla bir kareye tıklar (yapının ayrıntı paneli açılır). */
export async function selectTile(page: Page, x: number, z: number): Promise<void> {
  await page.getByTestId("tool-select").click();
  const p = await tilePoint(page, x, z);
  await page.mouse.click(p.x, p.y);
}

/**
 * Oturulabilir küçük bir mahalleyi fareyle kurar: ev, dört kare hat ve boru, rüzgâr türbini ve
 * ona bitişik su pompası. Bitince seç aracına döner.
 */
export async function buildNeighbourhood(page: Page, viewSize = 20): Promise<{ hx: number; hz: number }> {
  const { hx, hz } = await findNeighbourhood(page);
  await look(page, hx + 3, hz, viewSize);
  await placeWithMouse(page, "Konut", "house", hx, hz);
  await placeWithMouse(page, "Enerji ve altyapı", "wind_turbine", hx + 5, hz);
  await placeWithMouse(page, "Enerji ve altyapı", "water_pump", hx + 6, hz);
  await dragNetwork(page, "power", { x: hx + 1, z: hz }, { x: hx + 4, z: hz });
  await expect.poll(async () => (await hookState(page)).powerTiles).toBe(4);
  await dragNetwork(page, "water", { x: hx + 1, z: hz }, { x: hx + 4, z: hz });
  await expect.poll(async () => (await hookState(page)).pipeTiles).toBe(4);
  await page.getByTestId("tool-select").click();
  return { hx, hz };
}
