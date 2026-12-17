import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { SERIES } from "./palette";

/**
 * Küçük SVG grafikleri (harici grafik kütüphanesi yok). Kurallar: tek eksen, 2 piksel
 * çizgi, kılcal ızgara, en fazla 24 piksel sütun, iki ve daha fazla seride lejant,
 * fareyle/klavyeyle okunan değerler ve her grafiğin bir tablo görünümü.
 * Renkler koyu yüzey için doğrulanmış sıralı paletten gelir (bkz. `palette.ts`).
 */
export { SERIES };

export interface Series {
  name: string;
  color: string;
  values: readonly (number | null)[];
}

function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    setW(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

/** Temiz eksen değerleri: 0'dan en büyük değere 3–5 adım. */
/** Okunur bir adım: 1, 2, 2,5, 5 × 10ⁿ. Sayım verisinde (kişi, hane) adım tam sayıdır. */
function niceStep(raw: number, integer: boolean): number {
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const steps = integer && pow < 10 ? [1, 2, 5, 10] : [1, 2, 2.5, 5, 10];
  const step = steps.map((m) => m * pow).find((s) => s >= raw) ?? raw;
  return integer ? Math.max(1, Math.round(step)) : step;
}

/** Bütün değerler tam sayı mı (ör. kişi sayısı)? Öyleyse eksen "0,3 kişi" gibi ara değer yazmaz. */
export function allIntegers(series: readonly Series[]): boolean {
  return series.every((s) => s.values.every((v) => v === null || Number.isInteger(v)));
}

export function niceTicks(max: number, count = 4, integer = false): number[] {
  if (!(max > 0)) return [0, 1];
  const step = niceStep(max / count, integer);
  const top = Math.ceil(max / step) * step;
  const out: number[] = [];
  for (let v = 0; v <= top + step * 1e-9; v += step) out.push(Math.round(v * 1e6) / 1e6);
  return out;
}

function niceRange(min: number, max: number, count = 4, integer = false): number[] {
  if (min >= 0) return niceTicks(max, count, integer);
  // Negatif değerler (ör. kasa ekside): sıfırı içeren simetrik olmayan aralık.
  const span = max - min;
  const step = niceStep(span / count, integer);
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const out: number[] = [];
  for (let v = lo; v <= hi + step * 1e-9; v += step) out.push(Math.round(v * 1e6) / 1e6);
  return out;
}

/** Eksen için kısa sayı: 1.250 → "1,3 B", 2.400.000 → "2,4 Mn". */
export function compact(v: number): string {
  const a = Math.abs(v);
  const f = (x: number, d: number) => new Intl.NumberFormat("tr-TR", { maximumFractionDigits: d }).format(x);
  if (a >= 1_000_000) return `${f(v / 1_000_000, 1)} Mn`;
  if (a >= 10_000) return `${f(v / 1_000, 0)} B`;
  return f(v, a < 10 ? 1 : 0);
}

function ChartFrame({
  title,
  subtitle,
  legend,
  table,
  children,
  empty,
}: {
  title: string;
  subtitle?: string;
  legend?: { name: string; color: string; kind: "line" | "rect" }[];
  table: ReactNode;
  children: ReactNode;
  empty?: string | null;
}) {
  const [asTable, setAsTable] = useState(false);
  return (
    <figure className="chart">
      <figcaption>
        <div>
          <strong>{title}</strong>
          {subtitle && <span className="muted small">{subtitle}</span>}
        </div>
        {!empty && (
          <button type="button" className="link-btn" onClick={() => setAsTable((t) => !t)} aria-pressed={asTable}>
            {asTable ? "Grafik" : "Tablo"}
          </button>
        )}
      </figcaption>
      {legend && legend.length > 1 && !empty && (
        <ul className="chart-legend">
          {legend.map((l) => (
            <li key={l.name}>
              <span className={`key ${l.kind}`} style={{ background: l.color }} />
              {l.name}
            </li>
          ))}
        </ul>
      )}
      {empty ? <p className="chart-empty muted small">{empty}</p> : asTable ? <div className="chart-table">{table}</div> : children}
    </figure>
  );
}

const PAD = { top: 10, right: 12, bottom: 24, left: 46 };
const HEIGHT = 168;

/**
 * Zaman serisi çizgi grafiği. `xs` her noktanın etiketi (ör. tarih), `format` değer
 * biçimi. Tek seride hafif alan dolgusu çizilir. Fare/klavye ile her noktadaki bütün
 * serilerin değeri okunur.
 */
export function LineChart({
  title,
  subtitle,
  labels,
  series,
  format,
  yMax,
  empty,
}: {
  title: string;
  subtitle?: string;
  labels: readonly string[];
  series: readonly Series[];
  format: (v: number) => string;
  yMax?: number;
  empty?: string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const n = labels.length;
  const tooFew = n < 2;
  const { ticks, lo, hi } = useMemo(() => {
    let mn = 0;
    let mx = 0;
    for (const s of series) for (const v of s.values) if (v !== null) {
      mn = Math.min(mn, v);
      mx = Math.max(mx, v);
    }
    if (yMax !== undefined) mx = Math.max(mx, yMax);
    const t = niceRange(mn, mx || 1, 4, allIntegers(series));
    return { ticks: t, lo: t[0], hi: t[t.length - 1] };
  }, [series, yMax]);
  const w = Math.max(120, width);
  const iw = w - PAD.left - PAD.right;
  const ih = HEIGHT - PAD.top - PAD.bottom;
  const x = (i: number) => PAD.left + (n <= 1 ? iw / 2 : (i / (n - 1)) * iw);
  const y = (v: number) => PAD.top + ih - ((v - lo) / (hi - lo || 1)) * ih;
  const path = (vals: readonly (number | null)[]) => {
    let d = "";
    let pen = false;
    vals.forEach((v, i) => {
      if (v === null) {
        pen = false;
        return;
      }
      d += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
      pen = true;
    });
    return d;
  };
  const pick = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - r.left;
    const i = Math.round(((px - PAD.left) / iw) * (n - 1));
    setHover(Math.max(0, Math.min(n - 1, i)));
  };
  const onKey = (e: KeyboardEvent<SVGSVGElement>) => {
    if (e.key === "ArrowLeft") setHover((h) => Math.max(0, (h ?? n) - 1));
    else if (e.key === "ArrowRight") setHover((h) => Math.min(n - 1, (h ?? -1) + 1));
    else return;
    e.preventDefault();
  };
  const xTicks = n > 1 ? [0, Math.floor((n - 1) / 2), n - 1] : [0];
  const single = series.length === 1;
  const table = (
    <table>
      <thead>
        <tr>
          <th>Tarih</th>
          {series.map((s) => (
            <th key={s.name}>{s.name}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {labels.map((l, i) => (
          <tr key={`${l}-${i}`}>
            <td>{l}</td>
            {series.map((s) => (
              <td key={s.name}>{s.values[i] === null ? "—" : format(s.values[i] as number)}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
  return (
    <ChartFrame
      title={title}
      subtitle={subtitle}
      legend={series.map((s) => ({ name: s.name, color: s.color, kind: "line" }))}
      table={table}
      empty={tooFew ? (empty ?? "Grafik için en az iki günlük veri gerekiyor; zaman ilerledikçe dolacak.") : null}
    >
      <div className="chart-plot" ref={ref}>
        {width > 0 && (
          <svg
            width={w}
            height={HEIGHT}
            role="img"
            aria-label={`${title}. Ayrıntı için tablo görünümünü aç ya da ok tuşlarıyla gez.`}
            tabIndex={0}
            onPointerMove={pick}
            onPointerLeave={() => setHover(null)}
            onKeyDown={onKey}
            onBlur={() => setHover(null)}
          >
            {ticks.map((t) => (
              <g key={t}>
                <line x1={PAD.left} x2={w - PAD.right} y1={y(t)} y2={y(t)} className={t === 0 ? "axis" : "grid"} />
                <text x={PAD.left - 6} y={y(t) + 4} textAnchor="end" className="tick">
                  {compact(t)}
                </text>
              </g>
            ))}
            {xTicks.map((i, k) => (
              <text key={i} x={x(i)} y={HEIGHT - 6} textAnchor={k === 0 ? "start" : k === xTicks.length - 1 ? "end" : "middle"} className="tick">
                {labels[i]}
              </text>
            ))}
            {single && (
              <path
                d={`${path(series[0].values)}L${x(n - 1).toFixed(1)},${y(Math.max(lo, 0)).toFixed(1)}L${x(0).toFixed(1)},${y(Math.max(lo, 0)).toFixed(1)}Z`}
                fill={series[0].color}
                opacity={0.1}
              />
            )}
            {series.map((s) => (
              <path key={s.name} d={path(s.values)} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            ))}
            {series.map((s) => {
              const last = s.values[n - 1];
              return last === null || last === undefined ? null : <circle key={s.name} cx={x(n - 1)} cy={y(last)} r={4} fill={s.color} className="end-dot" />;
            })}
            {hover !== null && (
              <g>
                <line x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={PAD.top + ih} className="crosshair" />
                {series.map((s) => {
                  const v = s.values[hover];
                  return v === null || v === undefined ? null : <circle key={s.name} cx={x(hover)} cy={y(v)} r={4} fill={s.color} className="end-dot" />;
                })}
              </g>
            )}
          </svg>
        )}
        {hover !== null && width > 0 && (
          <div className="chart-tip" style={{ left: Math.min(Math.max(x(hover), 70), w - 70) }}>
            <span className="muted small">{labels[hover]}</span>
            {series.map((s) => {
              const v = s.values[hover];
              return (
                <span key={s.name} className="tip-row">
                  <span className="key line" style={{ background: s.color }} />
                  <strong>{v === null || v === undefined ? "—" : format(v)}</strong>
                  {!single && <span className="muted small">{s.name}</span>}
                </span>
              );
            })}
          </div>
        )}
      </div>
    </ChartFrame>
  );
}

/** Gruplanmış sütun grafiği (ör. aylık gelir ve gider). */
export function ColumnChart({
  title,
  subtitle,
  labels,
  series,
  format,
  empty,
}: {
  title: string;
  subtitle?: string;
  labels: readonly string[];
  series: readonly Series[];
  format: (v: number) => string;
  empty?: string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<{ i: number; s: number } | null>(null);
  const n = labels.length;
  const max = Math.max(1, ...series.flatMap((s) => s.values.map((v) => v ?? 0)));
  const ticks = niceTicks(max, 4, allIntegers(series));
  const hi = ticks[ticks.length - 1];
  const w = Math.max(120, width);
  const iw = w - PAD.left - PAD.right;
  const ih = HEIGHT - PAD.top - PAD.bottom;
  const band = iw / Math.max(1, n);
  const gap = 2;
  const barW = Math.max(3, Math.min(24, (band * 0.7 - gap * (series.length - 1)) / series.length));
  const groupW = barW * series.length + gap * (series.length - 1);
  const y = (v: number) => PAD.top + ih - (v / hi) * ih;
  const bar = (x0: number, v: number) => {
    const top = y(v);
    const h = PAD.top + ih - top;
    const r = Math.min(4, h, barW / 2);
    // Üst köşeler yuvarlak, taban düz.
    return `M${x0},${PAD.top + ih}V${top + r}Q${x0},${top} ${x0 + r},${top}H${x0 + barW - r}Q${x0 + barW},${top} ${x0 + barW},${top + r}V${PAD.top + ih}Z`;
  };
  const step = Math.max(1, Math.ceil(n / Math.max(1, Math.floor(iw / 56))));
  const table = (
    <table>
      <thead>
        <tr>
          <th />
          {series.map((s) => (
            <th key={s.name}>{s.name}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {labels.map((l, i) => (
          <tr key={`${l}-${i}`}>
            <td>{l}</td>
            {series.map((s) => (
              <td key={s.name}>{format(s.values[i] ?? 0)}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
  const hv = hover ? series[hover.s].values[hover.i] ?? 0 : 0;
  return (
    <ChartFrame
      title={title}
      subtitle={subtitle}
      legend={series.map((s) => ({ name: s.name, color: s.color, kind: "rect" }))}
      table={table}
      empty={n === 0 ? (empty ?? "Henüz veri yok.") : null}
    >
      <div className="chart-plot" ref={ref}>
        {width > 0 && (
          <svg width={w} height={HEIGHT} role="img" aria-label={`${title}. Ayrıntı için tablo görünümünü aç.`} onPointerLeave={() => setHover(null)}>
            {ticks.map((t) => (
              <g key={t}>
                <line x1={PAD.left} x2={w - PAD.right} y1={y(t)} y2={y(t)} className={t === 0 ? "axis" : "grid"} />
                <text x={PAD.left - 6} y={y(t) + 4} textAnchor="end" className="tick">
                  {compact(t)}
                </text>
              </g>
            ))}
            {labels.map((l, i) => {
              const gx = PAD.left + band * i + (band - groupW) / 2;
              return (
                <g key={`${l}-${i}`}>
                  {series.map((s, k) => {
                    const v = s.values[i] ?? 0;
                    const x0 = gx + k * (barW + gap);
                    const on = hover?.i === i && hover.s === k;
                    return (
                      <g key={s.name}>
                        {v > 0 && <path d={bar(x0, v)} fill={s.color} opacity={hover && !on ? 0.55 : 1} />}
                        <rect
                          x={x0 - gap}
                          y={PAD.top}
                          width={barW + gap * 2}
                          height={ih}
                          fill="transparent"
                          tabIndex={0}
                          aria-label={`${l} · ${s.name}: ${format(v)}`}
                          onPointerEnter={() => setHover({ i, s: k })}
                          onFocus={() => setHover({ i, s: k })}
                          onBlur={() => setHover(null)}
                        />
                      </g>
                    );
                  })}
                  {i % step === 0 && (
                    <text x={PAD.left + band * i + band / 2} y={HEIGHT - 6} textAnchor="middle" className="tick">
                      {l}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        )}
        {hover && width > 0 && (
          <div className="chart-tip" style={{ left: Math.min(Math.max(PAD.left + band * hover.i + band / 2, 70), w - 70) }}>
            <span className="muted small">{labels[hover.i]}</span>
            <span className="tip-row">
              <span className="key rect" style={{ background: series[hover.s].color }} />
              <strong>{format(hv)}</strong>
              <span className="muted small">{series[hover.s].name}</span>
            </span>
          </div>
        )}
      </div>
    </ChartFrame>
  );
}

/**
 * Bir bütünün parçaları (ör. hane türleri). Değerler lejantta yazılır. Parçanın rengi verilmezse
 * sırasından gelir; varlığa bağlı renk (`color`) verilince süzülen parçalar başkalarının rengini almaz.
 */
export function SegmentedBar({
  title,
  parts,
  unit,
  foot,
}: {
  title: string;
  parts: { name: string; value: number; color?: string }[];
  unit: string;
  /** Kartın içinde, lejantın altında duran kısa açıklama. */
  foot?: ReactNode;
}) {
  const total = parts.reduce((a, p) => a + p.value, 0);
  const [hover, setHover] = useState<number | null>(null);
  return (
    <figure className="chart seg">
      <figcaption>
        <strong>{title}</strong>
      </figcaption>
      {total <= 0 ? (
        <p className="chart-empty muted small">Henüz veri yok.</p>
      ) : (
        <>
          <div className="seg-bar" role="img" aria-label={`${title}: ${parts.map((p) => `${p.name} ${p.value}`).join(", ")}`}>
            {parts.map((p, i) =>
              p.value > 0 ? (
                <span
                  key={p.name}
                  className={hover === i ? "on" : ""}
                  style={{ flexGrow: p.value, background: p.color ?? SERIES[i % SERIES.length] }}
                  title={`${p.name}: ${p.value} ${unit} (%${Math.round((p.value / total) * 100)})`}
                  onPointerEnter={() => setHover(i)}
                  onPointerLeave={() => setHover(null)}
                />
              ) : null,
            )}
          </div>
          <ul className="chart-legend seg-legend">
            {parts.map((p, i) => (
              <li key={p.name} className={hover === i ? "on" : ""}>
                <span className="key rect" style={{ background: p.color ?? SERIES[i % SERIES.length] }} />
                {p.name}
                <strong>{new Intl.NumberFormat("tr-TR").format(p.value)}</strong>
                <span className="muted small">%{Math.round((p.value / total) * 100)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {foot && <p className="seg-foot muted small">{foot}</p>}
    </figure>
  );
}

/** Tek bir başlık değeri. */
export function StatTile({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: "good" | "warn" | "bad" }) {
  return (
    <div className={`stat-tile${tone ? ` ${tone}` : ""}`}>
      <span className="muted small">{label}</span>
      <strong>{value}</strong>
      {sub && <span className="muted small">{sub}</span>}
    </div>
  );
}
