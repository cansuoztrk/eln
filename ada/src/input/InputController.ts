import type { CameraController } from "../engine/camera";
import type { PointerInfo, Tool } from "../session/tools";

export interface InputHost {
  camera: CameraController;
  /** Etkin araç; oyun dışında (menüde) null. */
  tool(): Tool | null;
  /** Sağ tık (sürüklemeden): aracı iptal et. */
  cancel(): void;
  invertWheel(): boolean;
  setGrabbing(on: boolean): void;
}

interface Tracked {
  id: number;
  x: number;
  y: number;
  sx: number;
  sy: number;
  button: number;
  type: string;
}

type Mode = "none" | "pending" | "pan" | "tooldrag" | "pinch" | "rightPending";

const DRAG_PX_MOUSE = 5;
const DRAG_PX_TOUCH = 10;

/**
 * Tuval üzerindeki bütün işaretçi hareketlerini tek yerde yorumlar:
 * - sol tık: araç (seç/yerleştir); sol sürükleme: kamera ya da araç (yol, fırça)
 * - sağ/orta sürükleme: kamera; sağ tık: iptal
 * - tekerlek: imlece doğru yakınlaşma
 * - dokunmatik: tek parmak kaydırır/çizer, iki parmak yakınlaştırır ve kaydırır
 */
export class InputController {
  private readonly pointers = new Map<number, Tracked>();
  private mode: Mode = "none";
  private primary: number | null = null;
  private pinchDist = 0;
  private pinchX = 0;
  private pinchY = 0;
  private samples: { t: number; x: number; y: number }[] = [];
  private hoverInfo: PointerInfo | null = null;
  private hoverDirty = false;
  private shift = false;
  enabled = false;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly host: InputHost,
  ) {
    canvas.addEventListener("pointerdown", this.onDown);
    canvas.addEventListener("pointermove", this.onMove);
    canvas.addEventListener("pointerup", this.onUp);
    canvas.addEventListener("pointercancel", this.onCancel);
    canvas.addEventListener("pointerleave", this.onLeave);
    canvas.addEventListener("touchend", this.onTouchEnd, { passive: false });
    canvas.addEventListener("wheel", this.onWheel, { passive: false });
    canvas.addEventListener("contextmenu", this.onContext);
    window.addEventListener("keydown", this.onKeyMod);
    window.addEventListener("keyup", this.onKeyMod);
    window.addEventListener("blur", this.onBlur);
  }

  dispose(): void {
    const c = this.canvas;
    c.removeEventListener("pointerdown", this.onDown);
    c.removeEventListener("pointermove", this.onMove);
    c.removeEventListener("pointerup", this.onUp);
    c.removeEventListener("pointercancel", this.onCancel);
    c.removeEventListener("pointerleave", this.onLeave);
    c.removeEventListener("touchend", this.onTouchEnd);
    c.removeEventListener("wheel", this.onWheel);
    c.removeEventListener("contextmenu", this.onContext);
    window.removeEventListener("keydown", this.onKeyMod);
    window.removeEventListener("keyup", this.onKeyMod);
    window.removeEventListener("blur", this.onBlur);
  }

  /** Araç değiştiğinde ya da oyun dışına çıkıldığında yarım hareketi bırakır. */
  reset(): void {
    if (this.mode === "tooldrag") {
      const p = this.primary !== null ? this.pointers.get(this.primary) : undefined;
      if (p) this.host.tool()?.dragEnd(this.info(p), true);
    }
    this.mode = "none";
    this.primary = null;
    this.host.setGrabbing(false);
  }

  /** Her karede çağrılır: fare duruyorken kamera kaysa da önizleme güncel kalır. */
  frame(cameraMoved: boolean): void {
    if (!this.enabled) return;
    if (this.mode === "none" && this.hoverInfo && (this.hoverDirty || cameraMoved)) {
      this.hoverDirty = false;
      this.host.tool()?.hover({ ...this.hoverInfo, shift: this.shift });
    }
  }

  private local(e: PointerEvent | WheelEvent): { x: number; y: number } {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private info(t: Tracked): PointerInfo {
    return { px: t.x, py: t.y, pointerType: t.type, shift: this.shift };
  }

  private onDown = (e: PointerEvent): void => {
    if (!this.enabled) return;
    const { x, y } = this.local(e);
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {
      // bazı tarayıcılarda yakalama başarısız olabilir; sorun değil
    }
    this.pointers.set(e.pointerId, { id: e.pointerId, x, y, sx: x, sy: y, button: e.button, type: e.pointerType });
    this.host.camera.stopInertia();

    if (this.pointers.size === 2 && e.pointerType === "touch") {
      // İkinci parmak: başlamış bir araç hareketi iptal edilir, kıstırma başlar.
      if (this.mode === "tooldrag" && this.primary !== null) {
        const p = this.pointers.get(this.primary);
        if (p) this.host.tool()?.dragEnd(this.info(p), true);
      }
      this.mode = "pinch";
      this.startPinch();
      return;
    }
    if (this.pointers.size > 1) return;

    this.primary = e.pointerId;
    this.samples = [{ t: performance.now(), x, y }];
    if (e.button === 2) {
      this.mode = "rightPending";
      return;
    }
    if (e.button === 1) {
      e.preventDefault();
      this.mode = "pan";
      this.host.setGrabbing(true);
      return;
    }
    if (e.button !== 0) return;
    const tool = this.host.tool();
    if (tool?.drags) {
      this.mode = "tooldrag";
      tool.dragStart(this.info(this.pointers.get(e.pointerId)!));
    } else {
      this.mode = "pending";
    }
  };

  private startPinch(): void {
    const [a, b] = [...this.pointers.values()];
    this.pinchDist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
    this.pinchX = (a.x + b.x) / 2;
    this.pinchY = (a.y + b.y) / 2;
  }

  private onMove = (e: PointerEvent): void => {
    if (!this.enabled) return;
    const { x, y } = this.local(e);
    const t = this.pointers.get(e.pointerId);
    if (!t) {
      // Basılı olmayan fare: üzerinde gezinme.
      if (e.pointerType === "mouse") {
        this.hoverInfo = { px: x, py: y, pointerType: "mouse", shift: e.shiftKey };
        this.shift = e.shiftKey;
        this.hoverDirty = true;
      }
      return;
    }
    const dx = x - t.x;
    const dy = y - t.y;
    t.x = x;
    t.y = y;

    if (this.mode === "pinch") {
      if (this.pointers.size < 2) return;
      const [a, b] = [...this.pointers.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      const cx = (a.x + b.x) / 2;
      const cy = (a.y + b.y) / 2;
      this.host.camera.panPixels(cx - this.pinchX, cy - this.pinchY);
      this.host.camera.zoomAt(this.pinchDist / dist, cx, cy);
      this.pinchDist = dist;
      this.pinchX = cx;
      this.pinchY = cy;
      return;
    }
    if (e.pointerId !== this.primary) return;
    if (e.pointerType === "mouse") {
      this.hoverInfo = { px: x, py: y, pointerType: "mouse", shift: e.shiftKey };
      this.shift = e.shiftKey;
    }
    const threshold = e.pointerType === "touch" ? DRAG_PX_TOUCH : DRAG_PX_MOUSE;
    const moved = Math.hypot(x - t.sx, y - t.sy) > threshold;
    if ((this.mode === "pending" || this.mode === "rightPending") && moved) {
      this.mode = "pan";
      this.host.setGrabbing(true);
      this.host.camera.panPixels(x - t.sx, y - t.sy);
      this.samples = [{ t: performance.now(), x, y }];
      return;
    }
    if (this.mode === "pan") {
      this.host.camera.panPixels(dx, dy);
      const now = performance.now();
      this.samples.push({ t: now, x, y });
      while (this.samples.length > 2 && now - this.samples[0].t > 90) this.samples.shift();
      return;
    }
    if (this.mode === "tooldrag") {
      this.host.tool()?.dragMove(this.info(t));
    }
  };

  private finish(e: PointerEvent, cancelled: boolean): void {
    const t = this.pointers.get(e.pointerId);
    if (!t) return;
    this.pointers.delete(e.pointerId);
    try {
      this.canvas.releasePointerCapture(e.pointerId);
    } catch {
      // yok sayılır
    }
    if (this.mode === "pinch") {
      if (this.pointers.size === 0) this.mode = "none";
      return;
    }
    if (e.pointerId !== this.primary) return;
    const info = this.info(t);
    const tool = this.host.tool();
    switch (this.mode) {
      case "pending":
        if (!cancelled) tool?.click(info);
        break;
      case "rightPending":
        if (!cancelled) this.host.cancel();
        break;
      case "pan": {
        this.host.setGrabbing(false);
        const s = this.samples;
        if (!cancelled && s.length >= 2) {
          const a = s[0];
          const b = s[s.length - 1];
          const dt = (b.t - a.t) / 1000;
          if (dt > 0.008 && performance.now() - b.t < 60) this.host.camera.fling((b.x - a.x) / dt, (b.y - a.y) / dt);
        }
        break;
      }
      case "tooldrag":
        tool?.dragEnd(info, cancelled);
        break;
      default:
        break;
    }
    this.mode = "none";
    this.primary = null;
    this.hoverDirty = true;
  }

  private onUp = (e: PointerEvent): void => {
    if (!this.enabled && this.mode === "none") return;
    this.finish(e, false);
  };

  private onCancel = (e: PointerEvent): void => {
    this.finish(e, true);
  };

  /**
   * Dokunmatikte tarayıcı, parmak kalkınca aynı noktaya uyumluluk için fare olayları ve bir `click`
   * daha üretir. Harita dokunuşu işaretçi olaylarıyla zaten işler (`finish`); dokunuş bir panel açtıysa
   * (telefonda ayrıntı paneli alttan açılır) bu "hayalet tıklama" panelin o noktaya gelen düğmesine
   * (örneğin tutamacına) düşer ve paneli hemen küçültürdü. Uyumluluk olayları bu yüzden iptal edilir.
   */
  private onTouchEnd = (e: TouchEvent): void => {
    if (e.cancelable) e.preventDefault();
  };

  private onLeave = (e: PointerEvent): void => {
    if (e.pointerType !== "mouse" || this.pointers.has(e.pointerId)) return;
    this.hoverInfo = null;
    if (this.enabled) this.host.tool()?.hover(null);
  };

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    if (!this.enabled) return;
    const { x, y } = this.local(e);
    let dy = e.deltaY;
    if (e.deltaMode === 1) dy *= 16;
    else if (e.deltaMode === 2) dy *= 400;
    if (this.host.invertWheel()) dy = -dy;
    // Dokunmatik yüzeyde kıstırma (ctrl + tekerlek) daha hassas gelir.
    const k = e.ctrlKey ? 0.01 : 0.0016;
    const factor = Math.exp(Math.max(-0.6, Math.min(0.6, dy * k)));
    this.host.camera.zoomAt(factor, x, y);
  };

  private onContext = (e: Event): void => {
    e.preventDefault();
  };

  private onKeyMod = (e: KeyboardEvent): void => {
    if (e.key !== "Shift") return;
    const down = e.type === "keydown";
    if (down === this.shift) return;
    this.shift = down;
    this.hoverDirty = true;
  };

  private onBlur = (): void => {
    this.shift = false;
    this.reset();
    this.pointers.clear();
  };
}
