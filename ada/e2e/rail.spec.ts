import { expect, test, type Locator, type Page } from "@playwright/test";
import { hookState, parseMoney, startNewGame, watchErrors, type AccountsInfo, type AircraftInfo, type FlightInfo, type LineInfo, type RailMode, type RailTownAction, type RailTownPlan, type TrainInfo, type TransportInfo, type WorldCounts } from "./helpers";
import { frame, mouseInput, touchInput, type Input, type Tile } from "./input";

/**
 * Aşama 4 uçtan uca: tramvay, metro, banliyö, hızlı tren ve havacılık (görev tanımındaki 29 adım).
 * Aynı senaryo masaüstünde fareyle, telefonda gerçek dokunma olaylarıyla (dokun, tek parmakla
 * sürükle, "Döndür" ve "Kur" onayı) oynanır.
 *
 * Yerleşim test kancasının planlayıcısından gelir (`src/session/railTownPlan.ts`): kameraya en yakın,
 * bütün adımların ve beş hattın oyunun bir kopyasında sırayla denenip doğrulandığı yer. Asıl oyunda her
 * adım oyuncunun araçlarıyla, arayüzden yapılır ve planın sırası korunur; her adımdan sonra dünyanın
 * sayımları (yapı, yol, şebeke, ray türleri) planın o adımdaki sayımlarıyla karşılaştırılır. Oyun
 * duraklatılmış kurulur; uzun aralıklar için kanca oyunun kendi 10 dakikalık adımlarını çalıştırır.
 * Hareket denetimleri oyun gerçekten akarken yapılır. Uçağın kalkışı ve inişi için görsel oynatım
 * tarifedeki ana taşınır (`seekAircraft`; simülasyona dokunmaz), sonra oyun hızıyla izlenir.
 */

type Act<K extends RailTownAction["kind"]> = Extract<RailTownAction, { kind: K }>;
type TrainSample = TrainInfo["sample"][number];
type PlaneSample = AircraftInfo["sample"][number];

const fmt = (n: number) => new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 }).format(Math.round(n));
/** Arayüzün `formatFlow`'u: sıfırdan büyük ama yarımdan küçük yolcu akışı "1'den az" yazar. */
const flowText = (n: number) => (!(n > 0) ? "0" : n < 0.5 ? "1'den az" : fmt(n));
/** İstatistik hat tablosunun yolcu hücresi: taşınan; binemeyen varsa "· N binemedi". */
const ridersCell = (d: { carried: number; unserved: number }) =>
  d.unserved > 0 ? `${flowText(d.carried)} · ${flowText(d.unserved)} binemedi` : flowText(d.carried);
const money = (n: number) => `${fmt(n)} ₺`;

/** Hat türlerine göre ay hesabının kalemleri (`src/game/sim/state.ts`). */
const INCOME_KEYS = ["tramFares", "metroFares", "railFares", "hsrFares", "airFares", "airportFees"];
const EXPENSE_KEYS = ["tramOperating", "metroOperating", "railOperating", "hsrOperating", "airOperating", "tramEnergy", "metroEnergy", "railEnergy", "hsrEnergy", "tramInfra", "metroInfra", "railInfra", "airInfra"];

async function transport(page: Page): Promise<TransportInfo> {
  const t = await page.evaluate(() => window.__adaTest!.transport());
  expect(t, "ulaşım özeti yok").not.toBeNull();
  return t!;
}

async function trains(page: Page): Promise<TrainInfo> {
  const t = await page.evaluate(() => window.__adaTest!.trains());
  expect(t, "tren katmanı yok").not.toBeNull();
  return t!;
}

async function aircraft(page: Page): Promise<AircraftInfo> {
  const a = await page.evaluate(() => window.__adaTest!.aircraft());
  expect(a, "uçak katmanı yok").not.toBeNull();
  return a!;
}

async function accounts(page: Page): Promise<AccountsInfo> {
  const a = await page.evaluate(() => window.__adaTest!.accounts());
  expect(a, "hesap yok").not.toBeNull();
  return a!;
}

const flights = (page: Page): Promise<FlightInfo[]> => page.evaluate(() => window.__adaTest!.flights());

/** Duraklatılmış oyunda saati bir sonraki hh:mm'ye ilerletir (oyunun kendi adımlarıyla). */
async function advanceTo(page: Page, hour: number, minute = 0): Promise<void> {
  const now = (await hookState(page)).minutes % 1440;
  let delta = hour * 60 + minute - now;
  if (delta <= 0) delta += 1440;
  await page.evaluate((h) => window.__adaTest!.advanceHours(h), delta / 60);
}

async function shot(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: test.info().outputPath(`${name}.png`) });
}

/** Noktanın (x, z) iki nokta arasındaki doğru parçasına uzaklığı. */
function segmentDistance(x: number, z: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const k = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / Math.max(1e-9, dx * dx + dz * dz)));
  return Math.hypot(x - (ax + k * dx), z - (az + k * dz));
}

async function counts(page: Page): Promise<WorldCounts> {
  const s = await hookState(page);
  return { buildings: s.buildings, roadTiles: s.roadTiles, powerTiles: s.powerTiles, pipeTiles: s.pipeTiles, trackTiles: s.trackTiles };
}

async function scenario(page: Page, input: Input, label: string): Promise<void> {
  // Yazılımla (SwiftShader) çizimde her kare ve ekran görüntüsü yavaştır; senaryo uzun.
  test.setTimeout(2_700_000);
  const errors = watchErrors(page);
  const details = page.getByRole("complementary", { name: "Ayrıntılar" });
  // Telefon genişliği (arayüzün CSS sınırıyla aynı): ayrıntı paneli alttan açılır.
  const narrow = page.viewportSize()!.width <= 760;
  // Her adımın başladığı an çıktıya yazılır: yavaş adımlar (yazılımla çizim) raporda görünsün.
  const t0 = Date.now();
  const mark = (n: number | "bitti") => console.log(`[${label}] ${n === "bitti" ? n : `${n}. adım`}: ${Math.round((Date.now() - t0) / 1000)} sn`);

  const closeDetails = async () => {
    if (await details.isVisible()) await input.press(details.getByRole("button", { name: "Kapat" }).first());
    await expect(details).toHaveCount(0);
  };

  /** Seç aracıyla bir kareye dokunur (yapı ayrıntısı açılır). */
  const inspect = async (tile: Tile) => {
    await closeDetails();
    await input.press(page.getByTestId("tool-select"));
    const [p] = await frame(page, input, [tile]);
    await input.tap(p);
    await expect(details).toBeVisible();
  };

  mark(1);
  // ── 1. Yeni oyun (sabit tohum, varsayılan orta boy harita; "Yaratıcı": bütçe sınırsız, harcamalar yine kaydedilir)
  await page.goto("/?test");
  await startNewGame(page, "Raylı Kasaba", 2026, "Yaratıcı");
  await input.press(page.getByTestId("speed-0"));
  await expect(page.getByTestId("speed-0")).toHaveAttribute("aria-pressed", "true");
  const plan = (await page.evaluate(() => window.__adaTest!.planRailTown())) as RailTownPlan | null;
  expect(plan, "başlangıç adasında senaryoya uygun yer bulunamadı").not.toBeNull();
  const P = plan!;
  const start = await counts(page);
  expect(start.buildings).toBe(0);

  // Plan adımları sırayla yapılır; sıra bozulursa (planın denediğinden farklı bir dünya) test durur.
  let cursor = 0;
  const ids = new Map<string, number>();
  const spots = new Map<string, Act<"build">>();
  const take = <K extends RailTownAction["kind"]>(kind: K, key: string): Act<K> => {
    const a = P.actions[cursor++];
    expect(a ? `${a.kind}:${a.key}` : "bitti", "adımlar planın sırasıyla yapılmalı").toBe(`${kind}:${key}`);
    return a as Act<K>;
  };
  const sameAsPlan = async (want: WorldCounts, what: string) => {
    await expect.poll(() => counts(page), { message: `${what}: dünya planın bu adımdaki hâliyle aynı değil` }).toEqual(want);
  };
  const at = (key: string): Tile => {
    const a = spots.get(key);
    expect(a, `${key} kurulmadı`).toBeTruthy();
    return { x: a!.cx, z: a!.cz };
  };

  /** "Döndür"e en az bir kez basılır (elle döndürülen yapıda otomatik yönlendirme kapanır), yön tutana dek. */
  const rotateTo = async (button: Locator, want: number, what: string) => {
    for (let i = 0; i < 4; i++) {
      await input.press(button);
      if ((await hookState(page)).buildRot === want) return;
    }
    throw new Error(`${what}: ${want} yönü seçilemedi`);
  };

  /** İnşa menüsünden yapıyı seçip planın yerine kurar (telefonda dokun, gerekirse döndür, "Kur"). */
  const build = async (key: string) => {
    const a = take("build", key);
    await closeDetails();
    await input.press(page.getByTestId("tool-buildMenu"));
    await input.press(page.getByRole("tab", { name: a.tab, exact: true }));
    await input.press(page.getByTestId(`build-${a.defId}`));
    // Masaüstünde menü açık kalır; yerleştirme seçenekleri (Döndür) menü kapanınca görünür.
    if (!input.touch) await input.press(page.getByRole("button", { name: "İnşa menüsünü kapat" }));
    if (a.turn !== null && !input.touch) await rotateTo(page.getByRole("region", { name: "Yerleştir seçenekleri" }).getByRole("button", { name: "Döndür" }), a.turn, key);
    const [p] = await frame(page, input, [{ x: a.cx, z: a.cz }]);
    await input.tap(p);
    if (input.touch) {
      const bar = page.getByRole("group", { name: "Yerleştirme" });
      if (a.turn !== null) await rotateTo(bar.getByRole("button", { name: "Döndür" }), a.turn, key);
      const ok = bar.getByRole("button", { name: "Kur" });
      await expect(ok, `${key} için yer onayı`).toBeEnabled();
      await input.press(ok);
    }
    await sameAsPlan(a.after, key);
    const id = await page.evaluate(([x, z]) => window.__adaTest!.buildingAt(x, z), [a.cx, a.cz] as const);
    const info = await page.evaluate((id) => window.__adaTest!.buildingInfo(id), id);
    expect(info, `${key} planın yerinde ve yönünde değil`).toMatchObject({ defId: a.defId, x: a.x, z: a.z, w: a.w, d: a.d, rot: a.rot });
    ids.set(key, id);
    spots.set(key, a);
    await input.press(page.getByTestId("tool-select"));
    return a;
  };

  /** Yol aracıyla şehir yolu çizer. */
  const road = async (key: string) => {
    const a = take("road", key);
    await closeDetails();
    await input.press(page.getByTestId("tool-road"));
    await input.press(page.getByTestId("road-mode-build"));
    await input.press(page.getByTestId("road-type-street"));
    const [p0, p1] = await frame(page, input, [
      { x: a.ax, z: a.az },
      { x: a.bx, z: a.bz },
    ]);
    await input.drag(p0, p1);
    await sameAsPlan(a.after, key);
    await input.press(page.getByTestId("tool-select"));
  };

  /** Şebeke aracıyla elektrik hattı ya da su borusu döşer. */
  const network = async (key: string) => {
    const a = take("network", key);
    await closeDetails();
    await input.press(page.getByTestId("tool-network"));
    await input.press(page.getByTestId(`network-${a.net}`));
    const [p0, p1] = await frame(page, input, [
      { x: a.ax, z: a.az },
      { x: a.bx, z: a.bz },
    ]);
    await input.drag(p0, p1);
    await sameAsPlan(a.after, key);
    await input.press(page.getByTestId("tool-select"));
  };

  /** İnşa menüsünün ray kartıyla ray aracını açar ve iki kare arasında sürükleyerek döşer. */
  const track = async (key: string) => {
    const a = take("track", key);
    await closeDetails();
    const spent = (await hookState(page)).spent;
    await input.press(page.getByTestId("tool-buildMenu"));
    await input.press(page.getByRole("tab", { name: a.tab, exact: true }));
    await input.press(page.getByTestId(`track-${a.track}`));
    await expect(page.getByTestId(`track-type-${a.track}`)).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("track-mode-build")).toHaveAttribute("aria-pressed", "true");
    const [p0, p1] = await frame(page, input, [
      { x: a.ax, z: a.az },
      { x: a.bx, z: a.bz },
    ]);
    await input.drag(p0, p1);
    await sameAsPlan(a.after, key);
    expect((await hookState(page)).spent, `${key}: ray bedeli harcamaya yazılmadı`).toBeGreaterThan(spent);
    await input.press(page.getByTestId("tool-select"));
  };

  /** Ulaşım panelinden hat aracını açar, adı yazar. */
  const startLine = async (a: Act<"line">) => {
    await closeDetails();
    await input.press(page.getByTestId("transport-stat"));
    await expect(page.getByTestId("transport-panel")).toBeVisible();
    await input.press(page.getByTestId(`new-${a.mode}-line`));
    await expect(page.getByTestId(`line-mode-${a.mode}`)).toHaveAttribute("aria-pressed", "true");
    await page.getByTestId("line-name").fill(a.name);
  };

  /** Raylı hattın duraklarını haritada sırayla seçer. */
  const pickStops = async (a: Act<"line">) => {
    for (let k = 0; k < a.stops.length; k++) {
      const s = a.stops[k];
      const [p] = await frame(page, input, [{ x: s.cx, z: s.cz }]);
      await input.tap(p);
      await expect(page.getByRole("list", { name: "Duraklar" }).locator("li"), `${a.name}: ${k + 1}. durak seçilemedi`).toHaveCount(k + 1);
    }
  };

  /**
   * Hattı kurar: önizlemedeki araç bedeli kurulurken harcanan tutara eşit olmalı (araç hat kurulurken
   * satın alınır); hat ayrıntısı açılır, hat çalışır.
   */
  const commitLine = async (a: Act<"line">): Promise<LineInfo> => {
    await expect(page.getByTestId("line-preview")).toBeVisible();
    // Araç sayısı planınki: taslağın sayacıyla (raylı taslak iki araçla, uçuş taslağı bir uçakla açılır).
    const count = page.getByTestId("draft-vehicles");
    for (let i = 0; i < 40 && Number(await count.textContent()) !== a.vehicles; i++) {
      const now = Number(await count.textContent());
      await input.press(page.getByTestId(now > a.vehicles ? "draft-vehicles-down" : "draft-vehicles-up"));
      await expect(count).toHaveText(String(now > a.vehicles ? now - 1 : now + 1));
    }
    await expect(count, `${a.name}: araç sayısı plandaki gibi seçilemedi`).toHaveText(String(a.vehicles));
    const cost = -parseMoney(await page.getByTestId("line-preview-fleet-cost").textContent());
    expect(cost, `${a.name}: araç bedeli önizlemede yok`).toBeGreaterThan(0);
    const before = (await hookState(page)).spent;
    await expect(page.getByTestId("line-commit")).toBeEnabled();
    await input.press(page.getByTestId("line-commit"));
    await expect(page.getByTestId("line-details")).toBeVisible();
    await expect(page.getByTestId("details-title")).toHaveText(a.name);
    expect((await hookState(page)).spent - before, `${a.name}: araç bedeli harcanmadı`).toBe(cost);
    const l = (await transport(page)).lines.find((x) => x.name === a.name);
    expect(l, `${a.name} hat listesinde yok`).toBeTruthy();
    expect(l!.mode).toBe(a.mode);
    expect(l!.ok, l!.problems.join(", ")).toBe(true);
    expect(l!.owned).toBe(a.vehicles);
    expect(l!.vehicles).toBeGreaterThan(0);
    await sameAsPlan(a.after, a.key);
    return l!;
  };

  /** Hattın treni oyun 3× hızda akarken izlenir: konumu değişmeli. */
  const watchTrain = async (mode: RailMode, line: number, speed: 1 | 3 = 3): Promise<TrainSample> => {
    const pick = async () => (await trains(page)).sample.filter((t) => t.mode === mode && t.line === line);
    await input.press(page.getByTestId(`speed-${speed}`));
    await expect.poll(async () => (await pick()).length, { message: `${mode} treni görünmüyor`, timeout: 30_000 }).toBeGreaterThan(0);
    let last = await pick();
    let moved: TrainSample | null = null;
    await expect
      .poll(
        async () => {
          await page.waitForTimeout(600);
          const now = await pick();
          for (const v of now) {
            const prev = last.find((p) => p.leg === v.leg) ?? last[0];
            if (prev && v.moving && Math.hypot(v.x - prev.x, v.z - prev.z) > 0.05) moved = v;
          }
          last = now;
          return moved !== null;
        },
        { message: `${mode} treni hareket etmiyor`, timeout: 120_000, intervals: [0] },
      )
      .toBe(true);
    await input.press(page.getByTestId("speed-0"));
    return moved!;
  };

  /**
   * Uçuşun görsel oynatımı `from` dakikasına taşınır ve oyun 3× hızda akarken izlenir; `done` görülen
   * konumlarda beklenen hareketi bulana dek (en çok iki dakika). Görülen konumlar döner.
   */
  const watchFlight = async (no: string, from: number, what: string, done: (seen: PlaneSample[]) => boolean): Promise<PlaneSample[]> => {
    expect(await page.evaluate((m) => window.__adaTest!.seekAircraft(m), from), `${what}: oynatım tarifeye taşınamadı`).toBe(true);
    const seen: PlaneSample[] = [];
    await input.press(page.getByTestId("speed-3"));
    await expect
      .poll(
        async () => {
          const p = (await aircraft(page)).sample.find((s) => s.flight === no);
          if (p) seen.push(p);
          return done(seen);
        },
        { message: `${what}: ${no} uçuşunda beklenen hareket görülmedi`, timeout: 120_000, intervals: [150] },
      )
      .toBe(true);
    await input.press(page.getByTestId("speed-0"));
    return seen;
  };

  /** İstatistik penceresinin ulaşım sekmesinde bir görünümü açar. */
  const statsView = async (view: string) => {
    if (!(await page.getByTestId("stats-tab-transport").isVisible())) await input.press(page.getByTestId("stats-btn"));
    await input.press(page.getByTestId("stats-tab-transport"));
    await input.press(page.getByTestId(`transport-view-${view}`));
    const panel = page.getByTestId(`transport-view-panel-${view}`);
    await expect(panel).toBeVisible();
    return panel;
  };
  const closeStats = async () => {
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  };

  mark(2);
  // ── 2. Konut bölgesi: gökdelenler ve apartmanlar; mahallenin su pompası ve güneş tarlası
  await build("pump");
  await build("solar");
  await build("tower1");
  await build("tower2");
  const home = await build("home1");
  await build("home2");
  await build("home3");
  await inspect(at("home1"));
  await expect(page.getByTestId("details-title")).toHaveText(home.name);
  await expect(page.getByTestId("building-road")).toHaveText("Yok");
  await closeDetails();

  mark(3);
  // ── 3. İş merkezleri: havalimanı bölgesinde iki ofis (kasabaya yolla bağlı değil)
  const office = await build("office1");
  await build("office2");
  await inspect(at("office1"));
  await expect(page.getByTestId("details-title")).toHaveText(office.name);
  await closeDetails();

  mark(4);
  // ── 4. Yol ağı: kasabanın ana yolu ve bölgenin yolu; yol boyunca elektrik ve su; bölgenin pompası ve türbini
  await road("main");
  await road("airportRoad");
  await network("power");
  await network("water");
  await build("airportPump");
  await build("airportTurbine");
  await network("airportPower");
  await network("airportWater");
  await inspect(at("home1"));
  await expect(page.getByTestId("building-road")).toHaveText("Var");
  await inspect(at("office1"));
  await expect(page.getByTestId("building-road")).toHaveText("Var");
  await closeDetails();

  mark(5);
  // ── 5. Tramvay rayları: ana yolun üstünde
  await track("tram");

  mark(6);
  // ── 6. Tramvay durakları ve deposu
  const stop = await build("tramStop1");
  await build("tramStop2");
  const depot = await build("tramDepot");
  await inspect(at("tramStop1"));
  await expect(page.getByTestId("details-title")).toHaveText(stop.name);
  await inspect(at("tramDepot"));
  await expect(page.getByTestId("details-title")).toHaveText(depot.name);
  await expect(page.getByTestId("depot-info")).toBeVisible();
  await expect(page.getByTestId("depot-used")).toContainText("0 /");
  await closeDetails();

  mark(7);
  // ── 7. Tramvay hattı: iki durak, gidiş-dönüş
  const tramAct = take("line", "tram");
  await startLine(tramAct);
  await pickStops(tramAct);
  await expect(page.getByTestId("line-preview")).toBeVisible();
  await expect(page.getByTestId("line-preview-operating")).toContainText("1 / gereken 1");

  mark(8);
  // ── 8. Tren satın al: raylı hat taslağı iki araçla açılır (`TRANSIT.defaultRailVehicles`); sayı seçilir,
  //    bedeli önizlemede görünür; "Hattı kur" araçları satın alır. Plan tek tramvay ister.
  await expect(page.getByTestId("draft-vehicles")).toHaveText("2");
  const twoTrams = parseMoney(await page.getByTestId("line-preview-fleet-cost").textContent());
  expect(twoTrams).toBeLessThan(0);
  await input.press(page.getByTestId("draft-vehicles-down"));
  await expect(page.getByTestId("draft-vehicles")).toHaveText("1");
  const oneTram = twoTrams / 2;
  await expect(page.getByTestId("line-preview-fleet-cost")).toHaveText(`−${money(-oneTram)}`);
  await input.press(page.getByTestId("draft-vehicles-up"));
  await expect(page.getByTestId("draft-vehicles")).toHaveText("2");
  await expect(page.getByTestId("line-preview-fleet-cost")).toHaveText(`−${money(-twoTrams)}`);
  await input.press(page.getByTestId("draft-vehicles-down"));
  await expect(page.getByTestId("draft-vehicles")).toHaveText(String(tramAct.vehicles));
  const tram = await commitLine(tramAct);
  await expect(page.getByTestId("line-vehicles")).toContainText(`${tram.vehicles} çalışıyor · 1 satın alınmış`);
  // Satın alma son işlemlerde: hattın adı ve bedeli.
  await input.press(page.getByTestId("money"));
  const firstTx = page.getByTestId("ledger").locator("li").first();
  await expect(firstTx).toContainText(tramAct.name);
  await expect(firstTx).toContainText(`−${money(-oneTram)}`);
  await input.press(page.getByTestId("money"));
  await inspect(at("tramDepot"));
  await expect(page.getByTestId("depot-used")).toContainText("1 /");
  await closeDetails();

  mark(9);
  // ── 9. Tramvay hareket ediyor (seferler 06.00–23.00; sabaha ilerlenir)
  await advanceTo(page, 7, 0);
  const movingTram = await watchTrain("tram", tram.id);
  await frame(page, input, [{ x: Math.floor(movingTram.x), z: Math.floor(movingTram.z) }]);
  await shot(page, `${label}-09-tramvay`);

  mark(10);
  // ── 10. Metro: iki yer altı istasyonu, sokaktan giriş ve depo (yer altı görünümü kendiliğinden açılır)
  await closeDetails();
  await input.press(page.getByTestId("tool-buildMenu"));
  await input.press(page.getByRole("tab", { name: "Metro", exact: true }));
  await input.press(page.getByTestId("build-metro_station"));
  await expect.poll(async () => (await hookState(page)).layer, { message: "metro istasyonu seçilince yer altı görünümü açılmadı" }).toBe("underground");
  await input.press(page.getByTestId("tool-select"));
  await expect.poll(async () => (await hookState(page)).layer).toBe("none");
  const station = await build("metro1");
  await build("metro2");
  await build("metroEntrance");
  await build("metroDepot");
  await inspect(at("metro1"));
  await expect(page.getByTestId("details-title")).toHaveText(station.name);
  await expect(page.getByTestId("station-info")).toBeVisible();
  await inspect(at("metroEntrance"));
  await expect(page.getByTestId("entrance-info")).toBeVisible();
  await closeDetails();

  mark(11);
  // ── 11. Metro tüneli istasyonların ve deponun altından
  await track("tunnel");
  await inspect(at("metroDepot"));
  await expect(page.getByTestId("depot-info")).toBeVisible();
  await closeDetails();

  mark(12);
  // ── 12. Metro hattı
  const metroAct = take("line", "metro");
  await startLine(metroAct);
  await expect.poll(async () => (await hookState(page)).layer, { message: "metro hattında yer altı görünümü açılmadı" }).toBe("underground");
  await pickStops(metroAct);
  const metro = await commitLine(metroAct);
  await closeDetails();

  mark(13);
  // ── 13. Metro treni çalışıyor
  const movingMetro = await watchTrain("metro", metro.id);
  await frame(page, input, [{ x: Math.floor(movingMetro.x), z: Math.floor(movingMetro.z) }]);
  await shot(page, `${label}-13-metro`);

  mark(14);
  // ── 14. İstasyonlar arasında yolcu taşındı: gün sonu kaydı, hat ve istasyon ayrıntısı
  await advanceTo(page, 0, 10);
  let tr = await transport(page);
  const metroDay = tr.lines.find((l) => l.id === metro.id)!.lastDay;
  expect(metroDay, "metro hattının dünkü kaydı yok").not.toBeNull();
  expect(metroDay!.riders, "metroya binen yok").toBeGreaterThan(0);
  expect(metroDay!.carried).toBeGreaterThan(0);
  await input.press(page.getByTestId("transport-stat"));
  await input.press(page.getByTestId(`line-row-${metro.id}`));
  await expect(page.getByTestId("line-day")).toBeVisible();
  await expect(page.getByTestId("line-riders")).toHaveText(fmt(metroDay!.riders));
  await inspect(at("metro1"));
  const flow = Number(((await page.getByTestId("station-flow").textContent()) ?? "").replace(/\./g, ""));
  expect(flow, "metro istasyonunda dün biniş + iniş yok").toBeGreaterThan(0);
  await closeDetails();

  mark(15);
  // ── 15. Banliyö: iki istasyon, depo, koridor rayı ve hat
  await build("commuter1");
  await build("commuter2");
  await build("railDepot");
  await track("corridor");
  const commuterAct = take("line", "commuter");
  await startLine(commuterAct);
  await pickStops(commuterAct);
  const commuter = await commitLine(commuterAct);
  await closeDetails();

  mark(16);
  // ── 16. Banliyö treni çalışıyor
  await advanceTo(page, 7, 0);
  const movingCommuter = await watchTrain("rail", commuter.id);
  await frame(page, input, [{ x: Math.floor(movingCommuter.x), z: Math.floor(movingCommuter.z) }]);
  await shot(page, `${label}-16-banliyo`);

  mark(17);
  // ── 17. Hızlı tren: iki istasyon, koridorun hızlı tren rayına yükseltilmesi, 10 dakikada bir sefer
  await build("hsr1");
  await build("hsr2");
  await track("hsrUpgrade");
  const hsrAct = take("line", "hsr");
  await startLine(hsrAct);
  await pickStops(hsrAct);
  await input.press(page.getByTestId(`draft-headway-${hsrAct.headway}`));
  await expect(page.getByTestId(`draft-headway-${hsrAct.headway}`)).toHaveAttribute("aria-pressed", "true");
  const hsr = await commitLine(hsrAct);
  expect(hsr.headway).toBe(hsrAct.headway);
  await closeDetails();

  mark(18);
  // ── 18. Hızlı tren yolculukları: tren gidiyor; gün sonunda yolcu, ana türü hızlı tren olan yolculuk ve tür istatistiği
  const movingHsr = await watchTrain("highSpeedRail", hsr.id);
  await frame(page, input, [{ x: Math.floor(movingHsr.x), z: Math.floor(movingHsr.z) }]);
  await shot(page, `${label}-18-hizli-tren`);
  await advanceTo(page, 0, 10);
  tr = await transport(page);
  const hsrDay = tr.lines.find((l) => l.id === hsr.id)!.lastDay;
  expect(hsrDay, "hızlı tren hattının dünkü kaydı yok").not.toBeNull();
  expect(hsrDay!.riders, "hızlı trene binen yok").toBeGreaterThan(0);
  expect(tr.journeys.mainModes.find((m) => m.mode === "highSpeedRail")?.trips ?? 0, "ana türü hızlı tren olan yolculuk yok").toBeGreaterThan(0);
  const hsrPanel = await statsView("highSpeedRail");
  const hsrRow = page.getByTestId("mode-lines-highSpeedRail").locator("tbody tr", { hasText: hsrAct.name });
  await expect(hsrRow.locator("td").nth(1)).toHaveText(ridersCell(hsrDay!));
  await expect(hsrPanel).toContainText("Dünkü yolcu");
  await shot(page, `${label}-18-istatistik`);
  await closeStats();

  mark(19);
  // ── 19. Havalimanı: kontrol kulesi ve uçak park yeri
  const tower = await build("tower");
  await build("stand");
  await inspect(at("tower"));
  await expect(page.getByTestId("details-title")).toHaveText(tower.name);
  await closeDetails();

  mark(20);
  // ── 20. Pist (önce), taksi yolları ve yolcu terminali
  await track("runway");
  await track("taxiWest");
  await track("taxiEast");
  await track("taxiRow");
  const terminal = await build("terminal");
  await inspect(at("terminal"));
  await expect(page.getByTestId("details-title")).toHaveText(terminal.name);
  await closeDetails();

  mark(21);
  // ── 21. Uçuş hattı: terminalden harita dışındaki bir şehre, pervaneli uçakla
  const flightAct = take("line", "flight");
  await startLine(flightAct);
  await input.press(page.getByTestId(`draft-aircraft-${flightAct.aircraft}`));
  await expect(page.getByTestId(`draft-aircraft-${flightAct.aircraft}`)).toHaveAttribute("aria-pressed", "true");
  const [tp] = await frame(page, input, [{ x: flightAct.stops[0].cx, z: flightAct.stops[0].cz }]);
  await input.tap(tp);
  await expect(page.getByTestId("air-stops").locator("li").first()).not.toContainText("haritada seç");
  await input.press(page.getByTestId("air-dest-virtual"));
  await input.press(page.getByTestId(`draft-virtual-${flightAct.virtual}`));
  await expect(page.getByTestId(`draft-virtual-${flightAct.virtual}`)).toHaveAttribute("aria-pressed", "true");
  const flightLine = await commitLine(flightAct);
  await closeDetails();
  expect(cursor, "planın bütün adımları yapılmalı").toBe(P.actions.length);

  mark(22);
  // ── 22. Uçak kalkıyor ve iniyor: bugünkü tarifenin ilk gidiş uçuşunun kalkışı, ilk dönüşünün inişi
  await advanceTo(page, 7, 0);
  const today = (await flights(page)).filter((f) => f.line === flightLine.id);
  const out = today.find((f) => f.out);
  const back = today.find((f) => !f.out);
  expect(out && back, "uçuş tarifesi boş").toBeTruthy();
  expect(out!.virtual).toBe(flightAct.virtual);
  await frame(page, input, [P.airport]);
  // Görsel uçağın pistin orta çizgisine uzaklığı (kare; pist planın iki ucu arasındaki düz çizgidir).
  const runway = P.actions.find((a) => a.kind === "track" && a.key === "runway") as Act<"track">;
  const offRunway = (s: PlaneSample) => segmentDistance(s.x, s.z, runway.ax + 0.5, runway.az + 0.5, runway.bx + 0.5, runway.bz + 0.5);
  // Kalkış: yerde pistte koşar, sonra en az 0,3 kare (30 m) yükselir; izleme bunu görene dek sürer.
  const fromGround = (seen: PlaneSample[]) => seen.slice(Math.max(0, seen.findIndex((s) => s.ground)));
  const climbed = (seen: PlaneSample[]) => {
    const after = fromGround(seen);
    if (!after.length || !after[0].ground) return false;
    const low = Math.min(...after.filter((s) => s.ground).map((s) => s.y));
    return after.some((s) => !s.ground && s.y > low + 0.3);
  };
  const up = fromGround(await watchFlight(out!.no, out!.takeoff - 0.5, "kalkış", climbed));
  const roll = up.filter((s) => s.ground);
  const climb = up.filter((s) => !s.ground);
  expect(Math.hypot(roll[roll.length - 1].x - roll[0].x, roll[roll.length - 1].z - roll[0].z), "kalkışta pistte ilerlemedi").toBeGreaterThan(0.5);
  expect(offRunway(roll[roll.length - 1]), "kalkış koşusu pistin üstünde değil").toBeLessThan(1);
  expect(Math.max(...climb.map((s) => s.y)), "kalkıştan sonra yükselmedi").toBeGreaterThan(Math.min(...roll.map((s) => s.y)) + 0.3);
  await shot(page, `${label}-22-kalkis`);
  // İniş: son yaklaşmada havada (alçalarak) görülür, sonra pistte yere iner.
  const fromAir = (seen: PlaneSample[]) => seen.slice(Math.max(0, seen.findIndex((s) => !s.ground)));
  const landed = (seen: PlaneSample[]) => {
    const after = fromAir(seen);
    return after.length > 0 && !after[0].ground && after.some((s) => s.ground);
  };
  const down = fromAir(await watchFlight(back!.no, back!.landing - 1, "iniş", landed));
  const approach = down.filter((s) => !s.ground);
  const touchdown = down.find((s) => s.ground)!;
  expect(approach[0].y, "inişte alçalmadı").toBeGreaterThan(touchdown.y + 0.2);
  expect(offRunway(touchdown), "teker koyma pistin üstünde değil").toBeLessThan(1);
  await shot(page, `${label}-22-inis`);

  mark(23);
  // ── 23. Yolcular farklı ulaşım türlerini kullanıyor: gün sonunda her hatta yolcu, ana türe göre dağılım
  await advanceTo(page, 0, 10);
  tr = await transport(page);
  for (const l of tr.lines) {
    expect(l.lastDay, `${l.name}: dünkü kayıt yok`).not.toBeNull();
    expect(l.lastDay!.carried, `${l.name}: dün yolcu taşımadı`).toBeGreaterThan(0);
  }
  const main = new Map(tr.journeys.mainModes.map((m) => [m.mode, m.trips]));
  for (const m of ["tram", "metro", "rail", "highSpeedRail"]) expect(main.get(m) ?? 0, `ana türü ${m} olan yolculuk yok`).toBeGreaterThan(0);
  expect(tr.unreachable, "yapılamayan yolculuk var").toBe(0);
  const journeys = await statsView("journeys");
  await expect(journeys.locator(".stat-tile", { hasText: "Toplu taşıma yolculuğu" })).toContainText(fmt(2 * tr.journeys.transit));
  for (const name of ["Tramvay", "Metro", "Banliyö", "Hızlı tren"]) await expect(journeys).toContainText(name);
  for (const [view, act] of [
    ["tram", tramAct],
    ["metro", metroAct],
    ["rail", commuterAct],
    ["highSpeedRail", hsrAct],
    ["air", flightAct],
  ] as const) {
    await statsView(view);
    await expect(page.getByTestId(`mode-lines-${view}`)).toContainText(act.name);
  }
  await shot(page, `${label}-23-turler`);
  await closeStats();

  mark(24);
  // ── 24. Gelir ve giderler: bu ayın birikimi, ay sonu raporu, bütçe paneli ve son işlemler
  const month = await accounts(page);
  for (const k of [...INCOME_KEYS, ...EXPENSE_KEYS]) expect(month.soFar[k] ?? 0, `bu ay ${k} birikmedi`).toBeGreaterThan(0);
  await input.press(page.getByTestId("money"));
  const econ = page.getByTestId("economy-panel");
  for (const k of [...INCOME_KEYS, ...EXPENSE_KEYS]) await expect(econ.getByText(month.labels[k], { exact: true }).first(), `bütçede ${k} yok`).toBeVisible();
  await input.press(page.getByTestId("money"));
  await page.evaluate(() => window.__adaTest!.advanceToNextMonth());
  const closed = await accounts(page);
  expect(closed.last, "ay sonu raporu yok").not.toBeNull();
  const report = closed.last!;
  for (const k of [...INCOME_KEYS, ...EXPENSE_KEYS]) expect(report.account[k] ?? 0, `ay sonu raporunda ${k} yok`).toBeGreaterThan(0);
  await input.press(page.getByTestId("money"));
  await expect(page.getByTestId("last-income")).toHaveText(money(report.income));
  await expect(page.getByTestId("last-expense")).toHaveText(money(report.expense));
  const monthName = ((await page.getByTestId("last-month").textContent()) ?? "").replace("Geçen ay:", "").trim();
  const ledger = page.getByTestId("ledger").locator("li");
  for (const k of [...INCOME_KEYS, ...EXPENSE_KEYS]) {
    const row = ledger.filter({ has: page.getByText(`${month.labels[k]} · ${monthName}`, { exact: true }) });
    await expect(row, `son işlemlerde ${k}`).toHaveCount(1);
    await expect(row).toContainText(INCOME_KEYS.includes(k) ? `+${money(report.account[k])}` : `−${money(report.account[k])}`);
  }
  await shot(page, `${label}-24-butce`);
  await input.press(page.getByTestId("money"));

  mark(25);
  // ── 25. Gece seferleri: metroya gece seferi; 01.30'da metro çalışır, gece seferi olmayan hatlar çekilir
  await closeDetails();
  await input.press(page.getByTestId("transport-stat"));
  await input.press(page.getByTestId(`line-row-${metro.id}`));
  await expect(page.getByTestId("line-details")).toBeVisible();
  const runsDay = (await page.getByTestId("line-runs").textContent()) ?? "";
  await input.press(page.getByTestId("line-schedule").locator("summary"));
  await input.press(page.getByTestId("line-night-30"));
  await expect(page.getByTestId("line-schedule-summary")).toContainText("gece 30 dk'da bir");
  await expect(page.getByTestId("line-night-capacity")).toBeVisible();
  await expect(page.getByTestId("line-runs")).not.toHaveText(runsDay);
  expect((await transport(page)).lines.find((l) => l.id === metro.id)!.nightHeadway).toBe(30);
  await closeDetails();
  await advanceTo(page, 1, 30);
  await expect.poll(() => page.evaluate(() => window.__adaTest!.night()), { message: "gece değil" }).toBeGreaterThan(0.5);
  await expect.poll(async () => (await trains(page)).byMode, { message: "gece yalnızca metro çalışmalı" }).toEqual({ tram: 0, metro: 1, rail: 0, highSpeedRail: 0 });
  const nightMetro = await watchTrain("metro", metro.id, 1);
  await frame(page, input, [{ x: Math.floor(nightMetro.x), z: Math.floor(nightMetro.z) }]);
  await shot(page, `${label}-25-gece`);

  mark(26);
  // ── 26. Kaydet
  await closeDetails();
  const saved = await hookState(page);
  const savedTr = await transport(page);
  const savedAcc = await accounts(page);
  const savedFlights = await flights(page);
  await input.press(page.getByTestId("save-btn"));
  await expect(page.getByTestId("save-status")).toContainText("Kaydedildi");

  mark(27);
  // ── 27. Sayfayı yenile
  await page.reload();
  const cont = page.getByRole("button", { name: /Oyuna devam et/ });
  await expect(cont).toBeVisible({ timeout: 30_000 });
  await expect(cont).toContainText("Raylı Kasaba");

  mark(28);
  // ── 28. Devam et
  await input.press(cont);
  await expect(page.getByTestId("game-name")).toHaveText("Raylı Kasaba", { timeout: 30_000 });

  mark(29);
  // ── 29. Bütün hatlar, raylar, hesaplar ve tarifeler korunmuş; oyun kaldığı yerden sürer
  const loaded = await hookState(page);
  for (const k of ["minutes", "money", "spent", "population", "households", "employed", "buildings", "powerTiles", "pipeTiles", "roadTiles", "reports"] as const) {
    expect(loaded[k], k).toBe(saved[k]);
  }
  expect(loaded.trackTiles).toEqual(saved.trackTiles);
  expect(loaded.speed).toBe(0);
  const backTr = await transport(page);
  expect(backTr.lines).toEqual(savedTr.lines);
  expect(backTr.lines.map((l) => l.mode).sort()).toEqual(["air", "highSpeedRail", "metro", "rail", "tram"]);
  expect(backTr.journeys.transit).toBeCloseTo(savedTr.journeys.transit, 6);
  expect(backTr.journeys.mainModes.map((m) => m.mode)).toEqual(savedTr.journeys.mainModes.map((m) => m.mode));
  expect(await accounts(page)).toEqual(savedAcc);
  expect(await flights(page)).toEqual(savedFlights);
  await input.press(page.getByTestId("transport-stat"));
  for (const l of backTr.lines) await expect(page.getByTestId(`line-row-${l.id}`)).toBeVisible();
  await input.press(page.getByTestId("transport-stat"));
  await watchTrain("metro", metro.id, 1);
  await shot(page, `${label}-29-devam`);
  mark("bitti");

  expect(errors, errors.join("\n")).toEqual([]);
  void narrow;
}

test("raylı sistemler ve havacılık: tramvay, metro, banliyö, hızlı tren, uçuş, gece, kayıt ve devam (masaüstü)", async ({ page }) => {
  await scenario(page, mouseInput(page), "desktop");
});

test.describe("telefon", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test("raylı sistemler ve havacılık: aynı senaryo dokunmayla (390×844)", async ({ page }) => {
    await scenario(page, await touchInput(page), "mobile");
  });
});
