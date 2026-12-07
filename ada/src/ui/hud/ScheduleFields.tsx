import { TRANSIT } from "../../game/sim/balance";
import { serviceHours, type LineSchedule } from "../../game/transport/lines";

type Schedule = Omit<LineSchedule, "headway">;

/** Saat etiketi: 6 → "06.00", 24 → "24.00". */
export function hourLabel(h: number): string {
  return `${String(h).padStart(2, "0")}.00`;
}

/** Sefer düzeninin kısa özeti: "06.00–23.00 · gece 30 dk" ya da "… · gece seferi yok". */
export function scheduleSummary(s: Schedule): string {
  const h = serviceHours({ ...s, headway: 1 });
  const day = h.day >= 24 ? "Gün boyu" : `${hourLabel(s.firstHour)}–${hourLabel(s.lastHour)}`;
  if (h.day >= 24) return day;
  return `${day} · ${s.nightHeadway > 0 ? `gece ${s.nightHeadway} dk'da bir` : "gece seferi yok"}`;
}

const HOURS = Array.from({ length: 24 }, (_, h) => h);

/**
 * Sefer saatleri ve gece seferi. Hat aracında ve hat panelinde aynı alanlar kullanılır; kapalı
 * hâlde yalnızca özet görünür (panel kalabalığı).
 */
export function ScheduleFields({ value, onChange, testPrefix }: { value: Schedule; onChange: (patch: Partial<Schedule>) => void; testPrefix: string }) {
  const allDay = value.lastHour - value.firstHour >= 24;
  return (
    <details className="fold" data-testid={`${testPrefix}-schedule`}>
      <summary>
        <span className="muted small">Sefer saatleri</span>
        <strong data-testid={`${testPrefix}-schedule-summary`}>{scheduleSummary(value)}</strong>
      </summary>
      <div className="fold-body">
        <div className="row schedule-hours">
          <label className="field compact">
            <span>İlk sefer</span>
            <select
              value={value.firstHour}
              onChange={(e) => {
                const first = Number(e.target.value);
                onChange({ firstHour: first, lastHour: Math.max(first + 1, value.lastHour) });
              }}
              data-testid={`${testPrefix}-first`}
            >
              {HOURS.map((h) => (
                <option key={h} value={h}>
                  {hourLabel(h)}
                </option>
              ))}
            </select>
          </label>
          <label className="field compact">
            <span>Gündüz seferleri biter</span>
            <select value={value.lastHour} onChange={(e) => onChange({ lastHour: Number(e.target.value) })} data-testid={`${testPrefix}-last`}>
              {HOURS.map((h) => h + 1)
                .filter((h) => h > value.firstHour)
                .map((h) => (
                  <option key={h} value={h}>
                    {hourLabel(h)}
                  </option>
                ))}
            </select>
          </label>
        </div>
        {!allDay && (
          <>
            <span className="muted small">Gece seferi (son seferden ilk sefere kadar)</span>
            <div className="chips choose" role="group" aria-label="Gece seferi">
              <button type="button" className={`chip${value.nightHeadway <= 0 ? " on" : ""}`} aria-pressed={value.nightHeadway <= 0} onClick={() => onChange({ nightHeadway: 0 })} data-testid={`${testPrefix}-night-0`}>
                Yok
              </button>
              {TRANSIT.nightHeadways.map((h) => (
                <button
                  key={h}
                  type="button"
                  className={`chip${value.nightHeadway === h ? " on" : ""}`}
                  aria-pressed={value.nightHeadway === h}
                  onClick={() => onChange({ nightHeadway: h })}
                  data-testid={`${testPrefix}-night-${h}`}
                >
                  {h} dk
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </details>
  );
}
