import type { ReactNode } from "react";
import { AUTOSAVE_CHOICES, DAY_SECONDS_CHOICES, type Settings } from "../../persistence/settings";
import { session } from "../../session/GameSession";
import { closeDialog, useUI } from "../../store/ui";
import { Dialog } from "../common/Dialog";

function Segmented<T extends string | number>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={String(o.value)} type="button" className={value === o.value ? "on" : ""} aria-pressed={value === o.value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Toggle({ checked, onChange, children, testId }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode; testId?: string }) {
  return (
    <label className="toggle">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} data-testid={testId} />
      <span className="toggle-track" aria-hidden="true" />
      <span>{children}</span>
    </label>
  );
}

/** 30 günlük ayın gerçek süresi: "2 sa 30 dk", "50 dk". */
function monthText(daySeconds: number): string {
  const minutes = Math.round((daySeconds * 30) / 60);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} dk`;
  return m ? `${h} sa ${m} dk` : `${h} sa`;
}

export function SettingsDialog() {
  const s = useUI((st) => st.settings);
  const memoryOnly = useUI((st) => st.memoryOnly);
  const set = (patch: Partial<Settings>) => session.updateSettings(patch);
  return (
    <Dialog
      id="settings"
      title="Ayarlar"
      eyebrow="Settings"
      footer={
        <button type="button" className="btn btn-primary" onClick={() => closeDialog("settings")}>
          Tamam
        </button>
      }
    >
      <div className="settings">
        <section>
          <h3>Görüntü</h3>
          <div className="field">
            <span>Gölgeler</span>
            <Segmented
              label="Gölgeler"
              value={s.shadows}
              onChange={(v) => set({ shadows: v })}
              options={[
                { value: "off", label: "Kapalı" },
                { value: "low", label: "Düşük" },
                { value: "high", label: "Yüksek" },
              ]}
            />
          </div>
          <div className="field">
            <span>Çözünürlük</span>
            <Segmented
              label="Çözünürlük"
              value={s.resolution}
              onChange={(v) => set({ resolution: v })}
              options={[
                { value: "low", label: "Düşük" },
                { value: "auto", label: "Otomatik" },
                { value: "high", label: "Yüksek" },
              ]}
            />
            <small className="muted">Yavaş cihazlarda "Düşük" ve gölgeleri kapatmak akıcılığı artırır.</small>
          </div>
          <Toggle checked={s.reducedMotion} onChange={(v) => set({ reducedMotion: v })}>
            Hareketi azalt (kamera geçişleri ve kaydırma ataleti kısalır)
          </Toggle>
          <Toggle checked={s.dayNight} onChange={(v) => set({ dayNight: v })}>
            Gece ve gündüz (ışık oyun saatine göre değişir; gece pencereler ve araç farları yanar)
          </Toggle>
          <Toggle checked={s.vehicles} onChange={(v) => set({ vehicles: v })} testId="setting-vehicles">
            Araçlar (yollarda trafik, otobüsler, feribotlar, trenler ve uçaklar; kapatmak yavaş cihazlarda akıcılığı artırır, simülasyonu değiştirmez)
          </Toggle>
        </section>

        <section>
          <h3>Kayıt</h3>
          <div className="field">
            <span>Otomatik kayıt</span>
            <Segmented
              label="Otomatik kayıt"
              value={s.autosaveMinutes}
              onChange={(v) => set({ autosaveMinutes: v })}
              options={AUTOSAVE_CHOICES.map((m) => ({ value: m, label: m === 0 ? "Kapalı" : `${m} dk` }))}
            />
            <small className="muted">
              Açıkken değişiklikler en geç bu süre içinde, ayrıca sekme gizlendiğinde ve menüye dönerken kaydedilir. Kapalıyken çıkışta sorulur.
            </small>
          </div>
          {memoryOnly && <p className="notice warn">Bu tarayıcıda kalıcı depolama kapalı; kayıtlar yalnızca bu oturumda tutuluyor.</p>}
        </section>

        <section>
          <h3>Oynanış</h3>
          <div className="field">
            <span>Gün uzunluğu</span>
            <Segmented
              label="Gün uzunluğu"
              value={s.daySeconds}
              onChange={(v) => set({ daySeconds: v })}
              options={DAY_SECONDS_CHOICES.map((sec) => ({ value: sec, label: `${sec / 60} dk` }))}
            />
            <small className="muted" data-testid="day-length-note">
              1× hızda bir oyun gününün gerçek süresi. Bir ay bunun yaklaşık 30 katı sürer: şu ayarla 1× hızda {monthText(s.daySeconds)}, 3× hızda {monthText(s.daySeconds / 3)}. Simülasyon her
              hızda aynı adımlarla işler; yalnızca zamanın akış hızı değişir.
            </small>
          </div>
          <Toggle checked={s.showGrid} onChange={(v) => set({ showGrid: v })}>
            Yerleştirirken kare ızgarasını göster (G)
          </Toggle>
          <Toggle checked={s.autoRotate} onChange={(v) => set({ autoRotate: v })}>
            Yapıların ön cephesini kendiliğinden yola ya da denize çevir
          </Toggle>
          <Toggle checked={s.invertWheel} onChange={(v) => set({ invertWheel: v })}>
            Fare tekerleğiyle yakınlaşma yönünü ters çevir
          </Toggle>
        </section>
      </div>
    </Dialog>
  );
}
