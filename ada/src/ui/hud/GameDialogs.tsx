import { useState } from "react";
import { session } from "../../session/GameSession";
import { closeDialog, openDialog, useUI } from "../../store/ui";
import { Dialog } from "../common/Dialog";
import { Icon } from "../common/icons";
import { formatPlayTime } from "../format";

export function GameMenuDialog() {
  const name = useUI((s) => s.gameName);
  const [draft, setDraft] = useState(name);
  const playTime = session.game?.meta.playTimeSec ?? 0;
  const commitName = () => {
    if (draft.trim() && draft.trim() !== name) session.renameGame(draft);
  };
  return (
    <Dialog id="gameMenu" title="Oyun menüsü" eyebrow="Menu" onClose={() => {
      commitName();
      closeDialog("gameMenu");
    }}>
      <label className="field">
        <span>Takımadanın adı</span>
        <div className="row">
          <input value={draft} maxLength={40} onChange={(e) => setDraft(e.target.value)} onBlur={commitName} onKeyDown={(e) => e.key === "Enter" && commitName()} />
        </div>
        <small className="muted">Oynama süresi: {formatPlayTime(playTime)}</small>
      </label>
      <div className="menu-list">
        <button type="button" className="btn btn-primary" data-autofocus onClick={() => {
          commitName();
          closeDialog("gameMenu");
        }}>
          <Icon name="play" />
          Oyuna dön
        </button>
        <button type="button" className="btn" onClick={() => void session.save("manual")}>
          <Icon name="save" />
          Kaydet
        </button>
        <button type="button" className="btn" onClick={() => openDialog("saveCopy")}>
          <Icon name="copy" />
          Kopya olarak kaydet…
        </button>
        <button type="button" className="btn" onClick={() => openDialog("saves")}>
          <Icon name="folder" />
          Kayıtlı oyunlar
        </button>
        <button type="button" className="btn" onClick={() => openDialog("settings")}>
          <Icon name="settings" />
          Ayarlar
        </button>
        <button type="button" className="btn" onClick={() => openDialog("help")}>
          <Icon name="help" />
          Kontroller
        </button>
        <button type="button" className="btn btn-ghost" data-testid="exit-to-menu" onClick={() => {
          commitName();
          closeDialog("gameMenu");
          void session.exitToMenu();
        }}>
          <Icon name="exit" />
          Ana menüye dön
        </button>
      </div>
    </Dialog>
  );
}

export function SaveCopyDialog() {
  const name = useUI((s) => s.gameName);
  const [draft, setDraft] = useState(`${name} (kopya)`);
  const submit = async () => {
    closeDialog("saveCopy");
    await session.saveCopy(draft);
  };
  return (
    <Dialog
      id="saveCopy"
      title="Kopya olarak kaydet"
      eyebrow="Save as"
      footer={
        <>
          <button type="button" className="btn" onClick={() => closeDialog("saveCopy")}>
            Vazgeç
          </button>
          <button type="button" className="btn btn-primary" onClick={() => void submit()} disabled={!draft.trim()}>
            <Icon name="copy" />
            Kaydet
          </button>
        </>
      }
    >
      <label className="field">
        <span>Kopyanın adı</span>
        <input value={draft} maxLength={40} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void submit()} />
        <small className="muted">Açık oyun aynı adla devam eder; kopya ayrı bir kayıt olarak listede görünür.</small>
      </label>
    </Dialog>
  );
}

export function ExitConfirmDialog() {
  return (
    <Dialog
      id="exitConfirm"
      title="Kaydedilmemiş değişiklikler var"
      eyebrow="Unsaved changes"
      onClose={() => void session.resolveLeave("cancel")}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={() => void session.resolveLeave("cancel")}>
            Vazgeç
          </button>
          <button type="button" className="btn btn-danger" onClick={() => void session.resolveLeave("discard")}>
            Kaydetmeden devam et
          </button>
          <button type="button" className="btn btn-primary" data-autofocus onClick={() => void session.resolveLeave("save")}>
            <Icon name="save" />
            Kaydet ve devam et
          </button>
        </>
      }
    >
      <p>Otomatik kayıt kapalı ya da son kayıt başarısız oldu. Son kayıttan beri yaptığın değişiklikler kaydedilmezse kaybolur.</p>
    </Dialog>
  );
}
