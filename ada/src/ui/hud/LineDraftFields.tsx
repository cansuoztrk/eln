import { Fragment, useRef, useState, type PointerEvent } from "react";
import { LINE_COLOR_NAMES, LINE_COLORS } from "../../game/transport/lines";
import { session } from "../../session/GameSession";
import type { LineDraftState } from "../../store/ui";
import { Icon } from "../common/icons";

/** Hat taslağının rengi: sekiz hat rengi, seçilen işaretli (haritada ve panellerde hat bu renkle görünür). */
export function LineColorField({ value }: { value: number }) {
  return (
    <div>
      <span className="muted small">Hat rengi</span>
      <div className="swatches" role="group" aria-label="Hat rengi">
        {LINE_COLORS.map((c, i) => (
          <button
            key={c}
            type="button"
            className={`swatch${value === i ? " on" : ""}`}
            style={{ background: c }}
            aria-pressed={value === i}
            aria-label={LINE_COLOR_NAMES[i]}
            title={LINE_COLOR_NAMES[i]}
            onClick={() => session.updateLineDraft({ color: i })}
            data-testid={`line-color-${i}`}
          />
        ))}
      </div>
    </div>
  );
}

/** Sürüklenen durak: başlangıçtaki satır ortaları (sürükleme boyunca sabit), işaretçinin ilk ve son yeri. */
interface StopDrag {
  from: number;
  to: number;
  pointer: number;
  mids: number[];
  y0: number;
  dy: number;
}

/**
 * Taslağın durakları: sırayla numaralı satırlar. Her satır tutamaktan sürüklenerek (fare ya da parmak)
 * ya da oklarla yeniden sıralanır, araya durak eklemeyi başlatır ya da durağı çıkarır. Sürüklerken satırlar
 * yerinde kalır (işaretçi tutamakta yakalı kalsın diye); bırakılacak yer bir çizgiyle gösterilir.
 */
export function StopList({ d, color, nameOf, pick }: { d: LineDraftState; color: string; nameOf: (id: number) => string; pick: string }) {
  const listRef = useRef<HTMLOListElement>(null);
  const dragRef = useRef<StopDrag | null>(null);
  const [drag, setDragState] = useState<StopDrag | null>(null);
  const setDrag = (v: StopDrag | null) => {
    dragRef.current = v;
    setDragState(v);
  };
  const n = d.stops.length;

  const start = (k: number) => (e: PointerEvent<HTMLSpanElement>) => {
    if ((e.pointerType === "mouse" && e.button !== 0) || n < 2) return;
    const rows = listRef.current?.querySelectorAll<HTMLElement>("li[data-stop]");
    if (!rows || rows.length !== n) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const mids = [...rows].map((li) => {
      const r = li.getBoundingClientRect();
      return r.top + r.height / 2;
    });
    setDrag({ from: k, to: k, pointer: e.pointerId, mids, y0: e.clientY, dy: 0 });
  };
  const move = (e: PointerEvent<HTMLSpanElement>) => {
    const cur = dragRef.current;
    if (!cur || e.pointerId !== cur.pointer) return;
    // Bırakılınca durağın gireceği sıra: ortası işaretçinin üstünde kalan diğer satırların sayısı.
    let to = 0;
    cur.mids.forEach((m, i) => {
      if (i !== cur.from && m < e.clientY) to++;
    });
    setDrag({ ...cur, to, dy: e.clientY - cur.y0 });
  };
  const finish = (e: PointerEvent<HTMLSpanElement>, drop: boolean) => {
    const cur = dragRef.current;
    if (!cur || e.pointerId !== cur.pointer) return;
    setDrag(null);
    if (drop && cur.to !== cur.from) session.moveLineStop(cur.from, cur.to);
  };

  return (
    <ol className="stop-list" aria-label="Duraklar" ref={listRef}>
      {d.insert?.at === 0 && <InsertSlot text={`Başa eklenecek ${pick} haritada seç.`} />}
      {d.stops.map((id, k) => {
        const via = d.mode === "ferry" ? (d.waypoints[k]?.length ?? 0) : 0;
        // Araya ekleme: iki durağın arasına (halkada son ile ilk durağın arasına da).
        const between = k < n - 1 || (d.loop && n >= 3);
        const here = d.insert?.at === k + 1;
        const dragging = drag?.from === k;
        const mark = drag && !dragging && drag.to === k ? (drag.to < drag.from ? "drop-above" : "drop-below") : undefined;
        const name = nameOf(id);
        return (
          <Fragment key={`${id}-${k}`}>
            <li
              data-stop={k}
              className={dragging ? "dragging" : mark}
              style={dragging ? { transform: `translateY(${drag.dy}px)` } : undefined}
              data-testid={`line-stop-${k}`}
            >
              <span
                className="stop-grip"
                title="Sürükleyerek sırala"
                aria-hidden="true"
                onPointerDown={start(k)}
                onPointerMove={move}
                onPointerUp={(e) => finish(e, true)}
                onPointerCancel={(e) => finish(e, false)}
                onLostPointerCapture={(e) => finish(e, false)}
                data-testid={`line-grip-${k}`}
              >
                <Icon name="grip" size={14} />
              </span>
              <span className="stop-num" style={{ background: color }}>
                {k + 1}
              </span>
              <span className="grow" title={name}>
                {name}
                {via > 0 && <small className="muted"> · sonra {via} ara nokta</small>}
              </span>
              <button
                type="button"
                className="icon-btn small"
                aria-label={`${k + 1}. durağı bir sıra yukarı taşı`}
                title="Yukarı taşı"
                disabled={k === 0}
                onClick={() => session.moveLineStop(k, k - 1)}
                data-testid={`line-up-${k}`}
              >
                <Icon name="arrowUp" size={14} />
              </button>
              <button
                type="button"
                className="icon-btn small"
                aria-label={`${k + 1}. durağı bir sıra aşağı taşı`}
                title="Aşağı taşı"
                disabled={k === n - 1}
                onClick={() => session.moveLineStop(k, k + 1)}
                data-testid={`line-down-${k}`}
              >
                <Icon name="arrowDown" size={14} />
              </button>
              {between ? (
                <button
                  type="button"
                  className={`icon-btn small${here ? " on" : ""}`}
                  aria-label={`${k + 1}. duraktan sonra araya durak ekle`}
                  aria-pressed={here}
                  title="Bu duraktan sonra araya durak ekle"
                  onClick={() => (here ? session.endLineInsert() : session.beginLineInsert(k))}
                  data-testid={`line-insert-${k}`}
                >
                  <Icon name="plus" size={14} />
                </button>
              ) : (
                <span className="icon-btn small" aria-hidden="true" />
              )}
              <button type="button" className="icon-btn small" aria-label={`${k + 1}. durağı çıkar`} title="Durağı çıkar" onClick={() => session.removeLineStop(k)} data-testid={`line-remove-${k}`}>
                <Icon name="close" size={14} />
              </button>
            </li>
            {here && <InsertSlot text={`Araya eklenecek ${pick} haritada seç.`} />}
          </Fragment>
        );
      })}
    </ol>
  );
}

function InsertSlot({ text }: { text: string }) {
  return (
    <li className="stop-insert" data-testid="line-insert-slot">
      <span className="stop-num" aria-hidden="true">
        +
      </span>
      <span className="grow">{text}</span>
      <button type="button" className="btn btn-ghost small" onClick={() => session.endLineInsert()}>
        Bitti
      </button>
    </li>
  );
}

/**
 * Listenin altındaki düzenleme düğmeleri: gidiş-dönüş hattın başına durak ekleme (seçilen durak yeni ilk
 * durak olur) ve yönü çevirme (ilk durak son, son durak ilk olur).
 */
export function StopActions({ d }: { d: LineDraftState }) {
  if (!d.stops.length) return null;
  const atStart = d.insert?.at === 0;
  return (
    <div className="row wrap stop-actions">
      {!d.loop && (
        <button
          type="button"
          className={`btn btn-ghost small${atStart ? " on" : ""}`}
          aria-pressed={atStart}
          onClick={() => (atStart ? session.endLineInsert() : session.beginLineInsert(-1))}
          data-testid="line-insert-start"
        >
          <Icon name="plus" size={14} />
          Başa durak ekle
        </button>
      )}
      <button type="button" className="btn btn-ghost small" disabled={d.stops.length < 2} onClick={() => session.reverseLine()} title="Duraklar ters sırayla gelir" data-testid="line-reverse">
        <Icon name="swap" size={14} />
        Yönü çevir
      </button>
    </div>
  );
}
