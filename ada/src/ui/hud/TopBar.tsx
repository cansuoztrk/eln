import { useEffect, useRef, useState } from "react";
import { formatMoney, formatMoneyShort } from "../../game/economy/economy";
import { session } from "../../session/GameSession";
import { openDialog, useUI, type SaveStatus } from "../../store/ui";
import { Icon } from "../common/icons";
import { LogoMark } from "../menu/Logo";
import { formatAgo, formatClock } from "../format";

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

function Ledger({ onClose }: { onClose: () => void }) {
  const ledger = useUI((s) => s.ledger);
  const spent = useUI((s) => s.spent);
  const refunded = useUI((s) => s.refunded);
  const unlimited = useUI((s) => s.unlimited);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node) && !(e.target as HTMLElement).closest?.(".money")) onClose();
    };
    window.addEventListener("pointerdown", onDown);
    return () => window.removeEventListener("pointerdown", onDown);
  }, [onClose]);
  return (
    <div ref={ref} className="popover ledger" role="dialog" aria-label="Son işlemler">
      <div className="ledger-head">
        <div>
          <span className="muted small">Toplam harcama</span>
          <strong>{formatMoney(spent)}</strong>
        </div>
        <div>
          <span className="muted small">Toplam iade</span>
          <strong>{formatMoney(refunded)}</strong>
        </div>
      </div>
      {unlimited && <p className="muted small">Yaratıcı mod: tutarlar kaydedilir ama bütçeden düşülmez.</p>}
      {ledger.length === 0 ? (
        <p className="muted small">Henüz işlem yok.</p>
      ) : (
        <ul>
          {ledger.map((t) => (
            <li key={t.id}>
              <span className="ledger-label">{t.label}</span>
              <span className={t.amount < 0 ? "minus" : "plus"}>{t.amount < 0 ? `−${formatMoney(-t.amount)}` : `+${formatMoney(t.amount)}`}</span>
              <span className="muted small">{formatAgo(t.at)}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="muted small">Vergi geliri ve bakım giderleri, zaman akışıyla birlikte Aşama 2'de gelecek.</p>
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
  const [ledgerOpen, setLedgerOpen] = useState(false);
  return (
    <header className="topbar">
      <div className="tb-left">
        <LogoMark size={34} title="ADA" />
        <div className="tb-name">
          <strong data-testid="game-name">{name}</strong>
          <SaveBadge />
        </div>
      </div>
      <div className="tb-center">
        <button
          type="button"
          className={`stat money${!unlimited && money < 0 ? " negative" : ""}`}
          onClick={() => setLedgerOpen((o) => !o)}
          aria-expanded={ledgerOpen}
          title="Bütçe: son işlemleri göster"
          data-testid="money"
        >
          <Icon name="coins" />
          <span className="stat-value">{unlimited ? "Sınırsız" : <span title={formatMoney(money)}>{formatMoneyShort(money)}</span>}</span>
        </button>
        <div className="stat" title="Yapı sayısı">
          <Icon name="city" />
          <span className="stat-value" data-testid="building-count">
            {buildings}
          </span>
          <small>yapı</small>
        </div>
        <button type="button" className="stat" title="Keşfedilen adalar (Adalar aracını aç)" onClick={() => session.setTool("regions")}>
          <Icon name="islands" />
          <span className="stat-value">
            {regionsUnlocked}/{regionsTotal}
          </span>
          <small>ada</small>
        </button>
        {ledgerOpen && <Ledger onClose={() => setLedgerOpen(false)} />}
      </div>
      <div className="tb-right">
        <SaveButton />
        <button type="button" className="icon-btn" title="Kontroller (H)" aria-label="Kontroller" onClick={() => openDialog("help")}>
          <Icon name="help" />
        </button>
        <button type="button" className="icon-btn" title="Oyun menüsü (Esc)" aria-label="Oyun menüsü" onClick={() => openDialog("gameMenu")} data-testid="game-menu-btn">
          <Icon name="menu" />
        </button>
      </div>
    </header>
  );
}
