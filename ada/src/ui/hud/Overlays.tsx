import { formatMoney } from "../../game/economy/economy";
import { session } from "../../session/GameSession";
import { dismissToast, useUI, type ToolId } from "../../store/ui";
import { Icon } from "../common/icons";

/** İmlecin yanındaki bilgi kutusu (maliyet, neden kurulamaz). */
export function CursorHint() {
  const hint = useUI((s) => s.hint);
  const touch = useUI((s) => s.touchUI);
  const unlimited = useUI((s) => s.unlimited);
  const dialogs = useUI((s) => s.dialogs.length);
  if (!hint || dialogs) return null;
  const style = touch
    ? undefined
    : {
        left: Math.min(hint.x + 18, window.innerWidth - 270),
        top: Math.min(hint.y + 22, window.innerHeight - 140),
      };
  let cost: string | null = null;
  if (hint.cost !== null && hint.cost !== 0) cost = hint.cost > 0 ? formatMoney(hint.cost) : `+${formatMoney(-hint.cost)}`;
  return (
    <div className={`cursor-hint tone-${hint.tone}${touch ? " docked" : ""}`} style={style} role="status" aria-live="polite">
      <div className="ch-head">
        <strong>{hint.title}</strong>
        {cost && <span className={`ch-cost${hint.cost! < 0 ? " gain" : ""}`}>{unlimited && hint.cost! > 0 ? `${cost} (sınırsız)` : cost}</span>}
      </div>
      {hint.lines.map((l, i) => (
        <div key={i} className="ch-line">
          {l}
        </div>
      ))}
    </div>
  );
}

export function Floaters() {
  const floaters = useUI((s) => s.floaters);
  return (
    <div className="floaters" aria-hidden="true">
      {floaters.map((f) => (
        <span key={f.id} className={`floater ${f.tone}`} style={{ left: f.x, top: f.y }}>
          {f.text}
        </span>
      ))}
    </div>
  );
}

export function Toasts() {
  const toasts = useUI((s) => s.toasts);
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.tone}`} onClick={() => dismissToast(t.id)}>
          {t.text}
        </div>
      ))}
    </div>
  );
}

/** Dokunmatik ekranda yapı yerleştirme onayı. */
export function TouchPlaceBar() {
  const pending = useUI((s) => s.pending);
  const tool = useUI((s) => s.tool);
  if (!pending || tool !== "build") return null;
  return (
    <div className="touch-bar" role="group" aria-label="Yerleştirme">
      <button type="button" className="btn" onClick={() => session.rotateBuilding()}>
        <Icon name="rotateRight" />
        Döndür
      </button>
      <button type="button" className="btn btn-primary" disabled={!pending.ok} onClick={() => session.confirmPlacement()}>
        <Icon name="check" />
        Kur
      </button>
      <button type="button" className="btn btn-ghost" onClick={() => session.setTool("select")}>
        İptal
      </button>
    </div>
  );
}

const TOOL_TIPS: Record<ToolId, string> = {
  select: "Sürükle: kaydır · Tekerlek: yakınlaş · Q/E: döndür · Yapıya ya da yola tıkla: ayrıntılar",
  build: "Tıkla: kur · R: döndür · Sağ tık/Esc: bitir",
  road: "Basılı tutup sürükle: yol ya da köprü · Shift: kaldır · Sağ tık: bitir",
  line: "Durağa tıkla: hatta ekle · Feribotta denize tıkla: ara nokta · Esc/sağ tık: son adımı geri al",
  network: "Basılı tutup sürükle: hat ya da boru · Shift: kaldır · Sağ tık: bitir",
  bulldoze: "Yapıya tıkla: yık · Yolda sürükle: kaldır · Sağ tık: bitir",
  terrain: "Basılı tut: uygula · Sağ sürükle: kaydır · Sağ tık: bitir",
  regions: "Bir adaya tıkla: ayrıntılar ve keşif",
  track: "Basılı tutup sürükle: ray döşe · Shift: kaldır · Sağ tık: bitir",
};

/** Uçuş hattı taslağında hat aracının ipucu (duraklar yerine havalimanları, ara nokta yok). */
const AIR_LINE_TIP = "Havalimanına tıkla: önce ana üs, sonra varış · Esc/sağ tık: son adımı geri al";

export function StatusLine() {
  const tool = useUI((s) => s.tool);
  const touch = useUI((s) => s.touchUI);
  const air = useUI((s) => s.lineDraft?.mode === "air");
  if (touch) return null;
  return <div className="status-line">{tool === "line" && air ? AIR_LINE_TIP : TOOL_TIPS[tool]}</div>;
}

export function Busy() {
  const busy = useUI((s) => s.busy);
  if (!busy) return null;
  return (
    <div className="busy" role="alert" aria-busy="true">
      <div className="spinner" aria-hidden="true" />
      <span>{busy}</span>
    </div>
  );
}

export function Fatal({ message }: { message: string }) {
  return (
    <div className="fatal">
      <div className="panel">
        <h2>ADA başlatılamadı</h2>
        <p>{message}</p>
        <button type="button" className="btn btn-primary" onClick={() => location.reload()}>
          Yeniden dene
        </button>
      </div>
    </div>
  );
}
