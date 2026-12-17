import { useRef, useState } from "react";
import { DIFFICULTIES, type DifficultyId } from "../../game/economy/balance";
import { formatMoneyShort, formatNumber } from "../../game/economy/economy";
import { formatDateLong } from "../../game/sim/calendar";
import { MAP_SIZES, type MapSizeId } from "../../game/world/generator";
import { session } from "../../session/GameSession";
import { closeDialog, useUI } from "../../store/ui";
import { Dialog } from "../common/Dialog";
import { Icon } from "../common/icons";
import { formatAgo, formatDate, formatPlayTime } from "../format";

export function SavesDialog() {
  const saves = useUI((s) => s.saves);
  const memoryOnly = useUI((s) => s.memoryOnly);
  const busy = useUI((s) => s.busy);
  const currentId = useUI((s) => s.gameId);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  return (
    <Dialog
      id="saves"
      title="Kayıtlı oyunlar"
      eyebrow="Saved games"
      wide
      footer={
        <>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void session.importSave(f);
            }}
          />
          <button type="button" className="btn" onClick={() => fileRef.current?.click()} disabled={!!busy}>
            <Icon name="upload" />
            Dosyadan içe aktar
          </button>
          <button type="button" className="btn btn-primary" onClick={() => closeDialog("saves")}>
            Tamam
          </button>
        </>
      }
    >
      {memoryOnly && (
        <p className="notice warn">Bu tarayıcı kalıcı depolamaya izin vermiyor (ör. gizli pencere). Kayıtlar sekme kapanınca silinir; korumak için dışa aktar.</p>
      )}
      {saves.length === 0 ? (
        <div className="empty">
          <Icon name="folder" size={36} />
          <p>Henüz kayıtlı oyun yok.</p>
          <p className="muted small">Yeni bir takımada kurduğunda oyun kendiliğinden kaydedilir. Başka bir cihazdan aldığın kayıt dosyasını da içe aktarabilirsin.</p>
        </div>
      ) : (
        <ul className="save-list">
          {saves.map((s) => {
            const size = MAP_SIZES[s.size as MapSizeId]?.label ?? s.size;
            const diff = DIFFICULTIES[s.difficulty as DifficultyId]?.name ?? s.difficulty;
            const confirming = confirmId === s.id;
            return (
              <li key={s.id} className="save-item">
                {s.preview ? <img src={s.preview} alt="" className="save-thumb" /> : <div className="save-thumb" />}
                <div className="save-info">
                  <div className="save-title">
                    <strong>{s.name}</strong>
                    {currentId === s.id && <span className="tag">açık</span>}
                  </div>
                  <div className="muted small" title={formatDate(s.savedAt)}>
                    Kaydedildi {formatAgo(s.savedAt)} · Oynama süresi {formatPlayTime(s.playTimeSec)}
                  </div>
                  <div className="chips">
                    {s.gameMinutes !== undefined && (
                      <span className="chip" title="Oyun içi tarih">
                        {formatDateLong(s.gameMinutes)}
                      </span>
                    )}
                    <span className="chip">{s.unlimited ? "Sınırsız bütçe" : formatMoneyShort(s.money)}</span>
                    {s.population !== undefined && <span className="chip">{formatNumber(s.population)} kişi</span>}
                    <span className="chip">{s.buildings} yapı</span>
                    <span className="chip">
                      {s.regionsUnlocked}/{s.regionsTotal} ada
                    </span>
                    <span className="chip">{size} harita</span>
                    <span className="chip">{diff}</span>
                  </div>
                </div>
                <div className="save-actions">
                  {confirming ? (
                    <>
                      <button type="button" className="btn btn-danger" onClick={() => void session.deleteSave(s.id).then(() => setConfirmId(null))}>
                        <Icon name="trash" />
                        Evet, sil
                      </button>
                      <button type="button" className="btn" onClick={() => setConfirmId(null)}>
                        Vazgeç
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={!!busy || currentId === s.id}
                        onClick={() => {
                          closeDialog("saves");
                          void session.loadGame(s.id);
                        }}
                      >
                        <Icon name="play" />
                        Aç
                      </button>
                      <button type="button" className="icon-btn" title="Dosya olarak dışa aktar" aria-label="Dışa aktar" onClick={() => void session.exportSave(s.id)}>
                        <Icon name="download" />
                      </button>
                      <button type="button" className="icon-btn danger" title="Sil" aria-label="Sil" onClick={() => setConfirmId(s.id)}>
                        <Icon name="trash" />
                      </button>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Dialog>
  );
}
