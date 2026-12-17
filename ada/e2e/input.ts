import { expect, type Locator, type Page } from "@playwright/test";

/**
 * Uçtan uca senaryoların oyuncu girişi: masaüstünde fare, telefonda gerçek dokunma olayları; ve
 * karelerin sahnenin hiçbir arayüz parçasının örtmediği kısmına sığdırılması (`frame`).
 */

export interface Pt {
  x: number;
  y: number;
}

export interface Tile {
  x: number;
  z: number;
}

/** Oyuncunun girişi: masaüstünde fare, telefonda dokunma. */
export interface Input {
  touch: boolean;
  /** En küçük görüş (dünya birimi): telefonda kareler parmakla seçilebilecek kadar büyük kalır. */
  minView: number;
  tap(p: Pt): Promise<void>;
  drag(a: Pt, b: Pt): Promise<void>;
  press(l: Locator): Promise<void>;
}

export function mouseInput(page: Page): Input {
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
export async function touchInput(page: Page): Promise<Input> {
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
export async function frame(page: Page, input: Input, tiles: Tile[]): Promise<Pt[]> {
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
