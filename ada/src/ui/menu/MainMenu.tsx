import { useEffect, useRef } from "react";
import { session } from "../../session/GameSession";
import { openDialog, useUI } from "../../store/ui";
import { Icon } from "../common/icons";
import { formatAgo } from "../format";
import { Logo } from "./Logo";
import { RELEASE } from "./release";

export function MainMenu() {
  const saves = useUI((s) => s.saves);
  const loaded = useUI((s) => s.savesLoaded);
  const busy = useUI((s) => s.busy);
  const latest = saves[0];
  const cardRef = useRef<HTMLDivElement>(null);

  // Arka plandaki kasaba kartın arkasında kalmasın: sahneyi boş kalan alanın ortasına kaydır.
  useEffect(() => {
    const place = () => {
      const card = cardRef.current;
      const camera = session.engine?.camera;
      if (!card || !camera) return;
      const r = card.getBoundingClientRect();
      const W = window.innerWidth;
      const H = window.innerHeight;
      if (W >= 900) camera.setScreenOffset(Math.round((r.right + W) / 2 - W / 2), 0);
      else if (H > r.height + 220) camera.setScreenOffset(0, Math.round(r.top / 2 - H / 2));
      else camera.setScreenOffset(0, 0);
    };
    place();
    const ro = new ResizeObserver(place);
    if (cardRef.current) ro.observe(cardRef.current);
    window.addEventListener("resize", place);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", place);
      session.engine?.camera.setScreenOffset(0, 0);
    };
  }, []);

  return (
    <div className="menu-screen">
      <div className="menu-card" ref={cardRef}>
        <Logo />
        <nav className="menu-actions" aria-label="Ana menü">
          {latest && (
            <button type="button" className="btn btn-primary btn-lg" onClick={() => void session.continueLatest()} disabled={!!busy}>
              <Icon name="play" />
              <span className="btn-stack">
                Oyuna devam et
                <small>
                  {latest.name} · {formatAgo(latest.savedAt)}
                </small>
              </span>
            </button>
          )}
          <button type="button" className={`btn btn-lg${latest ? "" : " btn-primary"}`} onClick={() => openDialog("newGame")} disabled={!!busy}>
            <Icon name="islands" />
            Yeni oyun
          </button>
          <button type="button" className="btn btn-lg" onClick={() => openDialog("saves")} disabled={!loaded || !!busy}>
            <Icon name="folder" />
            Kayıtlı oyunlar{saves.length ? ` (${saves.length})` : ""}
          </button>
          <button type="button" className="btn btn-lg" onClick={() => openDialog("settings")}>
            <Icon name="settings" />
            Ayarlar
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => openDialog("help")}>
            <Icon name="help" />
            Kontroller ve sürüm durumu
          </button>
        </nav>
      </div>
      <footer className="menu-foot">
        Aşama {RELEASE.phase} · sürüm {RELEASE.version} · Bütün görseller kodla üretilir; harici dosya yok.
      </footer>
    </div>
  );
}
