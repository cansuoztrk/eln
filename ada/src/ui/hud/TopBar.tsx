import { useEffect, useRef } from "react";
import { formatMoney, formatMoneyShort, formatNumber } from "../../game/economy/economy";
import { dateParts, formatDateLong, formatDateShort, formatTime, WEEKDAY_NAMES } from "../../game/sim/calendar";
import type { Speed } from "../../game/sim/TimeSystem";
import { session } from "../../session/GameSession";
import { openDialog, useUI, type SaveStatus } from "../../store/ui";
import { Icon } from "../common/icons";
import { LogoMark } from "../menu/Logo";
import { formatClock } from "../format";
import { CityPanel, EconomyPanel, InfraPanel } from "./Panels";
import { TransportPanel, TransportStat } from "./TransportPanels";

function saveBadgeText(st: SaveStatus, autosave: number): string | null {
  switch (st.state) {
    case "saving":
      return "Kaydediliyor…";
    case "saved":
      return st.at ? `Kaydedildi · ${formatClock(st.at)}` : "Kaydedildi";
    case "dirty":
      return autosave ? "Değişiklikler kaydedilecek" : "Kaydedilmemiş değişiklik";
    case "error":
      return "Kaydedilemedi";
    default:
      return null;
  }
}

function SaveBadge() {
  const st = useUI((s) => s.saveStatus);
  const autosave = useUI((s) => s.settings.autosaveMinutes);
  const text = saveBadgeText(st, autosave);
  if (!text) return null;
  return (
    <span className={`save-badge ${st.state}`} title={st.message ?? undefined} data-testid="save-status">
      {text}
    </span>
  );
}

/** Kaydet düğmesi; dar ekranda ad ve kayıt yazısı gizlenince durumu küçük bir noktayla gösterir. */
function SaveButton() {
  const st = useUI((s) => s.saveStatus);
  const autosave = useUI((s) => s.settings.autosaveMinutes);
  const text = saveBadgeText(st, autosave);
  return (
    <button
      type="button"
      className="icon-btn save-btn"
      data-state={st.state}
      title={text ? `Kaydet (Ctrl+S) · ${text}` : "Kaydet (Ctrl+S)"}
      aria-label={text ? `Kaydet. ${text}` : "Kaydet"}
      onClick={() => void session.save("manual")}
      data-testid="save-btn"
    >
      <Icon name="save" />
      <span className="save-dot" aria-hidden="true" />
    </button>
  );
}

const SPEEDS: { value: Speed; label: string; title: string }[] = [
  { value: 0, label: "", title: "Duraklat (Boşluk)" },
  { value: 1, label: "1×", title: "Normal hız (Shift+1)" },
  { value: 2, label: "2×", title: "İki kat hız (Shift+2)" },
  { value: 3, label: "3×", title: "Üç kat hız (Shift+3)" },
];

/** Oyun saati ve hız düğmeleri. */
export function TimeControls() {
  const clock = useUI((s) => s.clock);
  const speed = useUI((s) => s.speed);
  const autoPaused = useUI((s) => s.autoPaused);
  const p = dateParts(clock);
  const paused = speed === 0;
  return (
    <div className={`time-controls${paused ? " paused" : ""}`} data-testid="time-controls">
      <div className="clock" title={`${WEEKDAY_NAMES[p.weekday]}, ${formatDateLong(clock)}${autoPaused && !paused ? " · pencere açıkken zaman durur" : ""}`}>
        <span className="clock-date" data-testid="clock-date">
          <span className="long">{formatDateLong(clock)}</span>
          <span className="short">{formatDateShort(clock)}</span>
        </span>
        <span className="clock-time" data-testid="clock-time">
          {formatTime(clock)}
        </span>
      </div>
      <div className="speed-group" role="group" aria-label="Oyun hızı">
        {SPEEDS.map((s) => (
          <button
            key={s.value}
            type="button"
            className={`speed-btn${speed === s.value ? " on" : ""}`}
            aria-pressed={speed === s.value}
            title={s.title}
            aria-label={s.value === 0 ? "Duraklat" : `${s.value} kat hız`}
            data-testid={`speed-${s.value}`}
            onClick={() => (s.value === 0 ? session.togglePause() : session.setSpeed(s.value))}
          >
            {s.value === 0 ? <Icon name={paused ? "play" : "pause"} size={16} /> : s.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function happinessTone(v: number | null): string {
  if (v === null) return "";
  if (v < 35) return " bad";
  if (v < 55) return " warn";
  return " good";
}

/** Elektrik ve su durumu: ihtiyacı karşılanmayan yapı varsa uyarı rengi. */
function InfraStat({ onClick, open }: { onClick: () => void; open: boolean }) {
  const t = useUI((s) => s.sim?.totals);
  const pw = t?.power.without ?? 0;
  const ww = t?.water.without ?? 0;
  const label = `Altyapı: ${pw ? `${pw} yapıda elektrik yok` : "elektrik tamam"}, ${ww ? `${ww} yapıda su yok` : "su tamam"}`;
  return (
    <button type="button" className="stat infra-stat" onClick={onClick} aria-expanded={open} title={label} aria-label={label} data-testid="infra-stat">
      <span className={`infra-dot${pw ? " bad" : ""}`}>
        <Icon name="bolt" size={17} />
        {pw > 0 && <b>{pw}</b>}
      </span>
      <span className={`infra-dot water${ww ? " bad" : ""}`}>
        <Icon name="drop" size={17} />
        {ww > 0 && <b>{ww}</b>}
      </span>
    </button>
  );
}

function PanelPopover({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const el = e.target as HTMLElement;
      if (ref.current && !ref.current.contains(el) && !el.closest?.("[data-panel-toggle]")) onClose();
    };
    window.addEventListener("pointerdown", onDown);
    return () => window.removeEventListener("pointerdown", onDown);
  }, [onClose]);
  return (
    <div ref={ref} className="popover panel-pop">
      {children}
    </div>
  );
}

export function TopBar() {
  const name = useUI((s) => s.gameName);
  const money = useUI((s) => s.money);
  const unlimited = useUI((s) => s.unlimited);
  const buildings = useUI((s) => s.buildingCount);
  const regionsUnlocked = useUI((s) => s.regionsUnlocked);
  const regionsTotal = useUI((s) => s.regionsTotal);
  const population = useUI((s) => s.sim?.totals.population ?? 0);
  const capacity = useUI((s) => s.sim?.totals.capacity ?? 0);
  const happiness = useUI((s) => s.sim?.totals.happiness ?? null);
  const panel = useUI((s) => s.panel);
  const layer = useUI((s) => s.layer);
  const layerMenu = useUI((s) => s.layerMenu);
  const close = () => useUI.setState({ panel: null });
  return (
    <header className="topbar">
      <div className="tb-left">
        <LogoMark size={34} title="ADA" />
        <div className="tb-name">
          <strong data-testid="game-name">{name}</strong>
          <SaveBadge />
        </div>
      </div>
      <TimeControls />
      <div className="tb-center">
        <button
          type="button"
          className={`stat money${!unlimited && money < 0 ? " negative" : ""}${panel === "economy" ? " on" : ""}`}
          onClick={() => session.togglePanel("economy")}
          aria-expanded={panel === "economy"}
          title="Bütçe: vergiler, bu ay ve son işlemler"
          data-testid="money"
          data-panel-toggle
        >
          <Icon name="coins" />
          <span className="stat-value">{unlimited ? "Sınırsız" : <span title={formatMoney(money)}>{formatMoneyShort(money)}</span>}</span>
        </button>
        <button
          type="button"
          className={`stat${panel === "city" ? " on" : ""}`}
          onClick={() => session.togglePanel("city")}
          aria-expanded={panel === "city"}
          title={`Nüfus: ${formatNumber(population)} / ${formatNumber(capacity)} konut kapasitesi`}
          data-testid="population"
          data-panel-toggle
        >
          <Icon name="people" />
          <span className="stat-value" data-testid="population-value">
            {formatNumber(population)}
          </span>
          <small>kişi</small>
        </button>
        <button
          type="button"
          className={`stat happiness${happinessTone(happiness)}${panel === "city" ? " on" : ""}`}
          onClick={() => session.togglePanel("city")}
          title={happiness === null ? "Mutluluk: şehirde henüz kimse yaşamıyor" : `Mutluluk: ${Math.round(happiness)} / 100`}
          data-testid="happiness"
          data-panel-toggle
        >
          <Icon name="smile" />
          <span className="stat-value" data-testid="happiness-value">
            {happiness === null ? "—" : Math.round(happiness)}
          </span>
        </button>
        <span data-panel-toggle className="infra-wrap">
          <InfraStat onClick={() => session.togglePanel("infra")} open={panel === "infra"} />
        </span>
        <TransportStat open={panel === "transport"} />
        <div className="stat stat-buildings" title="Yapı sayısı">
          <Icon name="city" />
          <span className="stat-value" data-testid="building-count">
            {buildings}
          </span>
          <small>yapı</small>
        </div>
        <button type="button" className="stat stat-islands" title="Keşfedilen adalar (Adalar aracını aç)" onClick={() => session.setTool("regions")}>
          <Icon name="islands" />
          <span className="stat-value">
            {regionsUnlocked}/{regionsTotal}
          </span>
          <small>ada</small>
        </button>
        {panel && (
          <PanelPopover onClose={close}>
            {panel === "economy" ? <EconomyPanel /> : panel === "city" ? <CityPanel /> : panel === "transport" ? <TransportPanel /> : <InfraPanel />}
          </PanelPopover>
        )}
      </div>
      <div className="tb-tools">
        <button
          type="button"
          className={`icon-btn${layer !== "none" || layerMenu ? " on" : ""}`}
          title="Bilgi katmanları (L)"
          aria-label="Bilgi katmanları"
          aria-expanded={layerMenu}
          onClick={() => useUI.setState((s) => ({ layerMenu: !s.layerMenu }))}
          data-testid="layers-btn"
          data-layer-toggle
        >
          <Icon name="layers" />
        </button>
        <button type="button" className="icon-btn tb-stats" title="Şehir istatistikleri (C)" aria-label="Şehir istatistikleri" onClick={() => session.openStats()} data-testid="stats-btn">
          <Icon name="chart" />
        </button>
      </div>
      <div className="tb-right">
        <SaveButton />
        <button type="button" className="icon-btn tb-help" title="Kontroller (H)" aria-label="Kontroller" onClick={() => openDialog("help")}>
          <Icon name="help" />
        </button>
        <button type="button" className="icon-btn" title="Oyun menüsü (Esc)" aria-label="Oyun menüsü" onClick={() => openDialog("gameMenu")} data-testid="game-menu-btn">
          <Icon name="menu" />
        </button>
      </div>
    </header>
  );
}
