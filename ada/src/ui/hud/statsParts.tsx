import { useLayoutEffect, useMemo, useRef, type ReactNode } from "react";
import { formatMoney } from "../../game/economy/economy";
import type { TrafficDay } from "../../game/sim/TrafficSystem";
import { session } from "../../session/GameSession";
import { closeDialog, type SimSnapshot } from "../../store/ui";

/** İstatistik penceresinin ortak parçaları (sekmeler arasında paylaşılır). */

export type Range = 30 | 90 | 0;

/** Gün sonlarında kaydedilen ulaşım özetleri (kayda yazılır; sahte veri yok), seçili aralıkta. */
export function useHistory(sim: SimSnapshot, range: Range): TrafficDay[] {
  const traffic = session.game?.sim.traffic;
  return useMemo(() => {
    void sim.version;
    const all = traffic?.history ?? [];
    return range ? all.slice(-range) : all.slice();
  }, [traffic, sim.version, range]);
}

export const signed = (v: number) => `${v >= 0 ? "+" : "−"}${formatMoney(Math.abs(Math.round(v)))}`;

/**
 * Yatay kaydırılan sekme satırında seçili sekmeyi görünür alana getirir: telefonda bir bağlantı pencereyi
 * doğrudan bir bölüme açtığında seçili sekme satırın dışında kalmasın. Yalnızca satırın yatay kaydırmasını
 * değiştirir (pencere ya da sayfa kaymaz).
 */
export function useSelectedTabInView(selected: string) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const row = ref.current;
    const on = row?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!row || !on) return;
    const r = row.getBoundingClientRect();
    const b = on.getBoundingClientRect();
    if (b.left < r.left) row.scrollLeft -= r.left - b.left + 8;
    else if (b.right > r.right) row.scrollLeft += b.right - r.right + 8;
  }, [selected]);
  return ref;
}

export function Section({ title, children, note }: { title: string; children: ReactNode; note?: ReactNode }) {
  return (
    <section className="st-section">
      <h4>{title}</h4>
      {children}
      {note && <p className="muted small">{note}</p>}
    </section>
  );
}

/** Bir yapıyı haritada göster: pencere kapanır, yapı seçilir ve kamera ona gider. */
export function ShowButton({ id, testId }: { id: number; testId?: string }) {
  return (
    <button
      type="button"
      className="link-btn"
      onClick={() => {
        closeDialog("stats");
        session.selectBuilding(id);
        session.focusBuilding(id);
      }}
      data-testid={testId}
    >
      Göster
    </button>
  );
}
