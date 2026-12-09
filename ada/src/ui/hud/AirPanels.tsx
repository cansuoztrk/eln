import { useState } from "react";
import { AIRCRAFT, AIRCRAFT_IDS, AIRPORT, runwayFits, virtualDestination, type AircraftId } from "../../game/catalog/air";
import { getBuildingDef } from "../../game/catalog/buildings";
import { formatMoney, formatNumber } from "../../game/economy/economy";
import type { Game } from "../../game/game";
import { airportBoard, boardClock, flightPhase, type BoardKind, type FlightPhase } from "../../game/sim/airBoard";
import type { Flight } from "../../game/sim/AirSystem";
import { airRotations } from "../../game/transport/airLines";
import { airportName, complexOfBuilding, complexStatus, type AirportComplex } from "../../game/transport/airports";
import { headwayChoices, LINE_COLORS, lineCode, lineDailyCost, lineFleetCost, type LinePlan } from "../../game/transport/lines";
import { session } from "../../session/GameSession";
import { useUI } from "../../store/ui";
import { Icon } from "../common/icons";
import { formatKm, formatMinutes, formatShare } from "../format";
import { modeLineTitle } from "../modes";
import { AircraftChoice, airportEndName, airTicketText, headwayLabel } from "./AirLineOptions";
import { HubInfo } from "./HubInfo";
import { FleetEditor } from "./LineFleet";
import { Meter } from "./Panels";
import { ScheduleFields, scheduleSummary } from "./ScheduleFields";

/**
 * Havacılık panelleri: uçuş hattının ayrıntısı ve havalimanı yapılarının bilgisi (kalkış ve varış
 * panosuyla). Saatler `AirSystem.day()` tarifesinden ve ayrık olaylı benzetimin sonuçlarından, yolcular
 * bugünkü yolculuk atamasından, dünkü sayılar son tamamlanan günün kayıtlarından okunur.
 */

function Fact({ label, value, tone, testId }: { label: string; value: React.ReactNode; tone?: "plus" | "minus" | "warn"; testId?: string }) {
  return (
    <li>
      <span>{label}</span>
      <strong className={tone} data-testid={testId}>
        {value}
      </strong>
    </li>
  );
}

const colorOf = (plan: LinePlan) => LINE_COLORS[plan.line.color % LINE_COLORS.length];

/** Bir yapının elektriği ve suyu var mı (kompleks durumu çalışan yapılarla hesaplanır). */
function activity(game: Game): (id: number) => boolean {
  return (id) => !!game.sim.city.sims.get(id)?.active;
}

/** Bugünün uçuşları ve bugünkü yolculuk atamasındaki yolcuları (atama yoksa null). */
function todayFlights(game: Game): { flights: readonly Flight[]; pax: Map<string, number> | null } {
  const day = game.sim.air.day();
  const load = game.sim.traffic.peek()?.air ?? null;
  return { flights: day.flights, pax: load ? new Map(load.flights.map((f) => [`${f.line}:${f.no}`, f.pax])) : null };
}

/** Uçuşun karşı ucu: haritadaki havalimanının adı ya da harita dışındaki şehir (`offMap`). */
function endName(game: Game, airports: readonly AirportComplex[], complex: number, virtual: string): { name: string; offMap: boolean } {
  if (complex < 0) return { name: virtualDestination(virtual)?.name ?? "Harita dışı", offMap: true };
  const cx = airports.find((c) => c.id === complex);
  return { name: cx ? airportName(game.world, airports, cx) : "Havalimanı", offMap: false };
}

/** Pano saati: "07.35"; ertesi gün ya da dün eki alt satırda küçük yazılır ("01.10" + "(+1)"). */
function BoardTime({ min }: { min: number }) {
  const [time, ...rest] = boardClock(min).split(" ");
  return (
    <>
      {time}
      {rest.length > 0 && <small>{rest.join(" ")}</small>}
    </>
  );
}

/**
 * Uçuş satırının durumu: evre ve rötar (DES saatleri; uydurma bir durum yok). Gerçekleşen ya da
 * beklenen saat (`at`) varsa alt satırda yazılır.
 */
function statusText(kind: BoardKind, phase: FlightPhase, f: Flight, delay: number): { text: string; at?: number; tone?: "warn" | "plus" } {
  const late = Math.round(delay);
  if (kind === "dep") {
    if (phase === "gate") return late > 0 ? { text: "Rötar", at: f.dep, tone: "warn" } : { text: "Zamanında" };
    if (phase === "taxiOut") return { text: "Taksi" };
    return { text: "Kalktı", at: f.takeoff, tone: "plus" };
  }
  if (phase === "gate" || phase === "taxiOut") return late > 0 ? { text: "Rötar", at: f.arr, tone: "warn" } : { text: "Zamanında" };
  if (phase === "airborne") return { text: "Havada" };
  if (phase === "taxiIn") return { text: "İndi" };
  return { text: "Vardı", at: f.arr, tone: "plus" };
}

function StatusCell({ st }: { st: ReturnType<typeof statusText> }) {
  return (
    <td className={st.tone}>
      {st.text}
      {st.at !== undefined && <small>{boardClock(st.at)}</small>}
    </td>
  );
}

function paxText(f: Flight, pax: Map<string, number> | null, yesterday: boolean): string {
  const v = yesterday ? f.pax : pax?.get(`${f.line}:${f.no}`);
  return v === undefined ? "—" : `${Math.round(v)}/${f.seats}`;
}

// ───────────────────────── Uçuş hattı ─────────────────────────

/** Uçak türünü değiştirme: eski uçakların hepsi satılır, aynı sayıda yeni türden alınır. */
function AircraftTypeEditor({ id, plan }: { id: number; plan: LinePlan }) {
  const line = plan.line;
  const cur: AircraftId = line.aircraft ?? "turboprop";
  const [want, setWant] = useState<AircraftId>(cur);
  const money = useUI((s) => s.money);
  const unlimited = useUI((s) => s.unlimited);
  const changed = want !== cur;
  const draft = changed ? session.previewLineAircraft(id, want) : null;
  const cost = changed ? lineFleetCost("air", line, { vehicles: line.vehicles, aircraft: want }) : 0;
  const block = draft ? (draft.ok ? session.game?.fleetProblem(draft, line.vehicles) : (draft.problems[0] ?? null)) : null;
  const short = cost > 0 && !unlimited && cost > money;
  return (
    <div className="fleet-fields" data-testid="line-aircraft">
      <AircraftChoice value={want} onChange={setWant} testPrefix="line" />
      {changed && (
        <>
          {(block || short) && (
            <ul className="problems" data-testid="aircraft-problems">
              {[block, short ? "Bütçe yetersiz." : null].filter(Boolean).map((p) => (
                <li key={p}>
                  <Icon name="alert" size={14} /> {p}
                </li>
              ))}
            </ul>
          )}
          <p className="muted small">
            {line.vehicles} {AIRCRAFT[cur].name.toLocaleLowerCase("tr")} satılır, {line.vehicles} {AIRCRAFT[want].name.toLocaleLowerCase("tr")} alınır.
          </p>
          <div className="row wrap">
            <button type="button" className="btn btn-primary" disabled={!!block || short} onClick={() => session.setLineAircraft(id, want)} data-testid="aircraft-apply">
              Türü değiştir ({cost >= 0 ? `−${formatMoney(cost)}` : `+${formatMoney(-cost)}`})
            </button>
            <button type="button" className="btn" onClick={() => setWant(cur)}>
              Vazgeç
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/** Uçuş hattının ayrıntısı (hat paneli). */
export function AirLineDetails({ id }: { id: number }) {
  useUI((s) => s.sim?.version);
  useUI((s) => s.worldRevision);
  const clock = useUI((s) => s.clock);
  const [confirm, setConfirm] = useState(false);
  const game = session.game;
  const plan = game?.sim.transit.planOf(id);
  if (!game || !plan) return null;
  const transit = game.sim.transit;
  const line = plan.line;
  const air = plan.ok ? plan.air : null;
  const a = AIRCRAFT[line.aircraft ?? "turboprop"];
  const minute = clock % 1440;
  const day = transit.lastDay.get(id) ?? null;
  const profit = day ? day.revenue - day.cost : 0;
  const fare = transit.fares.air;
  const rotations = air ? airRotations(plan) : 0;
  const home = line.stops[0] !== undefined ? airportEndName(game, line.stops[0]) : "—";
  const dest = line.virtual ? `${virtualDestination(line.virtual)?.name ?? "?"} (harita dışı)` : line.stops[1] !== undefined ? airportEndName(game, line.stops[1]) : "—";
  const refund = -lineFleetCost("air", line, { vehicles: 0, aircraft: line.aircraft });
  const today = todayFlights(game);
  const flights = today.flights.filter((f) => f.line === id);
  const yesterday = game.sim.air.lastFlights.filter((f) => f.line === id);
  const ySeats = yesterday.reduce((s, f) => s + f.seats, 0);
  const yPax = yesterday.reduce((s, f) => s + f.pax, 0);
  const yDelay = yesterday.length ? yesterday.reduce((s, f) => s + Math.max(0, f.dep - f.sched), 0) / yesterday.length : 0;
  return (
    <>
      <header className="panel-head" data-testid="line-details">
        <div>
          <div className="eyebrow">
            <span className="type-swatch inline" style={{ background: colorOf(plan) }} aria-hidden="true" /> <strong data-testid="line-code">{lineCode(line)} · </strong>
            {modeLineTitle("air")}
          </div>
          <h3 data-testid="details-title">{line.name}</h3>
          <span className="level" data-testid="air-route">
            {home} ↔ {dest}
          </span>
        </div>
        <button type="button" className="icon-btn" onClick={() => session.selectLine(null)} aria-label="Kapat" title="Kapat (Esc)">
          <Icon name="close" />
        </button>
      </header>
      {plan.ok ? (
        <p className="desc">
          <span className="plus">Çalışıyor.</span> Ana üsten kalkışlar: {scheduleSummary(line, true).toLocaleLowerCase("tr")}.
        </p>
      ) : (
        <ul className="problems" data-testid="line-problems">
          {plan.problems.map((p) => (
            <li key={p}>
              <Icon name="alert" size={15} /> {p}
            </li>
          ))}
        </ul>
      )}
      {plan.ok && plan.warnings.length > 0 && (
        <ul className="problems warn" data-testid="line-warnings">
          {plan.warnings.map((p) => (
            <li key={p}>
              <Icon name="alert" size={15} /> {p}
            </li>
          ))}
        </ul>
      )}
      <ul className="facts" data-testid="line-facts">
        <Fact label="Uçak türü" value={`${a.name} · ${a.seats} koltuk`} testId="line-aircraft-type" />
        <Fact label="Uçak" value={`${plan.vehicles} uçuyor · ${line.vehicles} satın alınmış`} testId="line-vehicles" />
        {air && (
          <>
            <Fact label="Uçuş" value={`${formatKm(air.km * 1000)} · gidiş ${formatMinutes(air.blockOut)} · dönüş ${formatMinutes(air.blockBack)}`} testId="line-air-block" />
            <Fact label="Bir tur (tarife)" value={formatMinutes(plan.cycle)} testId="line-cycle" />
            <Fact label="Etkin sefer aralığı" value={formatMinutes(plan.headway)} tone={plan.headway > line.headway ? "warn" : undefined} testId="line-headway" />
            <Fact label="Günde" value={`${rotations} gidiş + ${rotations} dönüş uçuşu`} testId="line-runs" />
            <Fact label="Günlük koltuk (iki yön)" value={formatNumber(2 * rotations * a.seats)} />
            <Fact label="Bilet" value={`${airTicketText(fare, air.km)} (${formatKm(air.km * 1000)})`} testId="line-ticket" />
          </>
        )}
      </ul>
      <h4>Sefer aralığı</h4>
      <div className="chips choose" role="group" aria-label="Sefer aralığı">
        {headwayChoices("air").map((h) => (
          <button key={h} type="button" className={`chip${line.headway === h ? " on" : ""}`} aria-pressed={line.headway === h} onClick={() => session.setLineHeadway(id, h)} data-testid={`line-headway-${h}`}>
            {headwayLabel(h)}
          </button>
        ))}
      </div>
      <ScheduleFields value={line} onChange={(patch) => session.setLineSchedule(id, patch)} testPrefix="line" air />
      <h4>Uçak türü</h4>
      <AircraftTypeEditor key={line.aircraft} id={id} plan={plan} />
      <h4>Uçaklar</h4>
      <FleetEditor key={`${line.vehicles}:${line.aircraft}`} id={id} plan={plan} />
      {flights.length > 0 && (
        <details className="fold">
          <summary>
            <span className="muted small">Bugünkü uçuşlar</span>
            <strong>{flights.length} uçuş</strong>
          </summary>
          <div className="fold-body board-wrap">
            <table className="board" data-testid="line-flights">
              <thead>
                <tr>
                  <th className="c-no">Uçuş</th>
                  <th className="c-time">Kalkış</th>
                  <th className="c-time">Varış</th>
                  <th className="c-status">Durum</th>
                  <th className="c-pax">Yolcu</th>
                </tr>
              </thead>
              <tbody>
                {flights.map((f) => {
                  const phase = flightPhase(f, minute);
                  const kind: BoardKind = phase === "gate" || phase === "taxiOut" ? "dep" : "arr";
                  const st = statusText(kind, phase, f, kind === "dep" ? f.dep - f.sched : f.arr - f.schedArr);
                  return (
                    <tr key={f.no}>
                      <td>
                        <strong>{f.no}</strong>
                      </td>
                      <td>
                        <BoardTime min={f.sched} />
                      </td>
                      <td>
                        <BoardTime min={f.schedArr} />
                      </td>
                      <StatusCell st={st} />
                      <td className="c-pax">{paxText(f, today.pax, false)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </details>
      )}
      <h4>Dün</h4>
      {day ? (
        <>
          <ul className="facts" data-testid="line-day">
            <Fact label="Uçmak isteyen yolcu" value={formatNumber(Math.round(day.riders))} testId="line-riders" />
            <Fact label="Uçan yolcu" value={formatNumber(Math.round(day.carried))} />
            {day.unserved >= 0.5 && <Fact label="Yer bulamayan (koltuk ya da terminal kapasitesi)" value={formatNumber(Math.round(day.unserved))} tone="warn" />}
            {yesterday.length > 0 && (
              <>
                <Fact label="Uçuş" value={`${yesterday.length} · ortalama doluluk ${formatShare(ySeats > 0 ? yPax / ySeats : 0)}`} testId="line-day-flights" />
                <Fact label="Ortalama kalkış rötarı" value={yDelay >= 0.5 ? formatMinutes(yDelay) : "yok"} tone={yDelay >= 15 ? "warn" : undefined} testId="line-day-delay" />
              </>
            )}
            <Fact label="En dolu uçuşta doluluk" value={formatShare(day.peak)} tone={day.peak >= 1 ? "warn" : undefined} />
            <Fact label="Bilet geliri" value={`+${formatMoney(Math.round(day.revenue))}`} tone="plus" />
            <Fact label="İşletme gideri" value={`−${formatMoney(Math.round(day.cost))}`} tone="minus" />
            <Fact label="Kâr / zarar" value={`${profit >= 0 ? "+" : "−"}${formatMoney(Math.round(Math.abs(profit)))}`} tone={profit >= 0 ? "plus" : "minus"} testId="line-profit" />
          </ul>
          <Meter value={Math.min(1, day.peak)} tone={day.peak >= 1 ? "bad" : day.peak > 0.85 ? "warn" : "info"} />
        </>
      ) : (
        <p className="muted small" data-testid="line-day-empty">
          Yolcu, gelir ve gider ilk gün sonunda hesaplanır. Bugünkü uçaklar ve tarifeyle işletme gideri günde {formatMoney(plan.ok ? Math.round(lineDailyCost(plan)) : 0)}.
        </p>
      )}
      <div className="panel-actions">
        <button type="button" className="btn" onClick={() => session.focusLine(id)}>
          <Icon name="focus" /> Göster
        </button>
        <button type="button" className="btn" onClick={() => session.editLine(id)} data-testid="line-edit">
          <Icon name="edit" /> Düzenle
        </button>
        {confirm ? (
          <>
            <button type="button" className="btn btn-danger" onClick={() => session.deleteLine(id)} data-testid="line-delete-confirm">
              <Icon name="trash" /> {refund > 0 ? `Evet, sil (uçaklar satılır: +${formatMoney(refund)})` : "Evet, sil"}
            </button>
            <button type="button" className="btn" onClick={() => setConfirm(false)}>
              Vazgeç
            </button>
          </>
        ) : (
          <button type="button" className="btn" onClick={() => setConfirm(true)} data-testid="line-delete">
            <Icon name="trash" /> Sil
          </button>
        )}
      </div>
    </>
  );
}

// ───────────────────────── Havalimanı ─────────────────────────

/** Kalkış ya da varış panosu: oyun saatine göre bitmemiş ya da az önce biten uçuşlar. */
function AirportBoard({ game, cx, airports }: { game: Game; cx: AirportComplex; airports: readonly AirportComplex[] }) {
  const clock = useUI((s) => s.clock);
  const [kind, setKind] = useState<BoardKind>("dep");
  const minute = clock % 1440;
  const today = todayFlights(game);
  const board = airportBoard(today.flights, game.sim.air.lastFlights, cx.id, kind, minute);
  return (
    <>
      <div className="row wrap board-head">
        <h4>Uçuş panosu</h4>
        <div className="segmented" role="group" aria-label="Pano">
          <button type="button" className={kind === "dep" ? "on" : ""} aria-pressed={kind === "dep"} onClick={() => setKind("dep")} data-testid="board-dep">
            Kalkış
          </button>
          <button type="button" className={kind === "arr" ? "on" : ""} aria-pressed={kind === "arr"} onClick={() => setKind("arr")} data-testid="board-arr">
            Varış
          </button>
        </div>
      </div>
      {board.rows.length ? (
        <div className="board-wrap">
          <table className="board" data-testid="airport-board">
            <thead>
              <tr>
                <th className="c-time">Saat</th>
                <th>{kind === "dep" ? "Nereye · uçuş" : "Nereden · uçuş"}</th>
                <th className="c-status">Durum</th>
                <th className="c-pax">Yolcu</th>
              </tr>
            </thead>
            <tbody>
              {board.rows.map((r) => {
                const f = r.flight;
                const st = statusText(kind, r.phase, f, r.delay);
                const place = endName(game, airports, kind === "dep" ? f.to : f.from, f.virtual);
                return (
                  <tr key={`${r.yesterday ? "y" : "t"}:${f.line}:${f.no}`}>
                    <td>
                      <BoardTime min={r.sched} />
                    </td>
                    <td className="board-place">
                      {place.name}
                      <small>
                        <strong>{f.no}</strong>
                        {place.offMap ? " · harita dışı" : ""}
                      </small>
                    </td>
                    <StatusCell st={st} />
                    <td className="c-pax">{paxText(f, today.pax, r.yesterday)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="muted small" data-testid="airport-board-empty">
          {kind === "dep" ? "Bugün buradan kalkacak başka uçuş yok." : "Bugün buraya inecek başka uçuş yok."}
        </p>
      )}
      {board.more > 0 && <p className="muted small">Bugün {board.more} uçuş daha var.</p>}
      <p className="muted small">Saatler tarifeden ve pist sırasıyla hesaplanan gerçekleşen saatlerden; yolcular bugünkü yolculuk atamasından.</p>
    </>
  );
}

const KIND_NAMES = { terminal: "Yolcu terminali", stand: "Apron park yeri", tower: "Kontrol kulesi", regional: "Bölgesel havalimanı" } as const;

/** Havalimanına bağlanmayan yapının ne istediği (kompleks kuralları: `resolveAirports`). */
const UNLINKED: Record<"terminal" | "stand" | "tower", string> = {
  terminal: "Arka cephesi bir apron park yerine ya da taksi yoluna değmeli.",
  stand: "Ön cephesindeki karede taksi yolu olmalı; taksi yolu bir terminale bağlanmalı.",
  tower: "Bir havalimanının pistine yeterince yakın olmalı.",
};

/**
 * Havalimanı yapısı (hazır havalimanı, terminal, park yeri, kule) seçilince yapı ayrıntısına eklenen
 * bölüm: kompleksin durumu ve kapasiteleri, park yerlerinin kullanımı, inebilen uçaklar, hatlar ve
 * kalkış/varış panosu.
 */
export function AirportInfo({ id }: { id: number }) {
  useUI((s) => s.sim?.version);
  useUI((s) => s.worldRevision);
  const game = session.game;
  const b = game?.world.buildings.get(id);
  const fac = b ? getBuildingDef(b.defId).air : undefined;
  if (!game || !b || !fac) return null;
  const world = game.world;
  const airports = game.sim.transport.airports();
  const cx = complexOfBuilding(airports, id);
  if (!cx) {
    return (
      <>
        <h4>Havalimanı</h4>
        <ul className="problems warn" data-testid="airport-unlinked">
          <li>
            <Icon name="alert" size={14} /> Bu {KIND_NAMES[fac.kind].toLocaleLowerCase("tr")} bir havalimanına bağlı değil. {fac.kind !== "regional" ? UNLINKED[fac.kind] : ""}
          </li>
        </ul>
      </>
    );
  }
  const st = complexStatus(world, cx, activity(game));
  const plans = [...game.sim.transit.plans().values()].filter((p) => p.line.mode === "air");
  const serving = plans.filter((p) => p.line.stops.some((s) => cx.terminals.includes(s)));
  let used = 0;
  for (const p of plans) {
    if (!p.air) continue;
    if (p.air.home.complex === cx.id) used += p.air.stands.length;
    if (p.air.away?.complex === cx.id) used += p.air.awayStands.length;
  }
  const total = cx.regional ? cx.regionalStands : cx.stands.length;
  const fits = AIRCRAFT_IDS.filter((a) => runwayFits(AIRCRAFT[a], cx.longestRunwayM));
  const stand = fac.kind === "stand" ? cx.stands.find((s) => s.id === id) : undefined;
  const terminal = fac.kind === "terminal" || fac.kind === "regional" ? id : cx.terminals[0];
  return (
    <>
      <h4>Havalimanı</h4>
      <ul className="facts" data-testid="airport-info">
        <Fact label="Ad" value={airportName(world, airports, cx)} testId="airport-name" />
        {cx.regional ? (
          <>
            <Fact label="Hazır yapı" value="terminal, kule ve pist" />
            <Fact label="Pist" value={`${formatNumber(cx.longestRunwayM)} m`} />
            <Fact label="Park yerleri" value={formatNumber(cx.regionalStands)} />
          </>
        ) : (
          <>
            <Fact label="Yapılar" value={`${cx.terminals.length} terminal · ${cx.towers.length} kule`} testId="airport-parts" />
            <Fact label="Pist" value={cx.runways.length ? `${cx.runways.length} · en uzun ${formatNumber(Math.round(cx.longestRunwayM))} m` : "yok"} tone={cx.runways.length ? undefined : "warn"} />
            <Fact label="Park yerleri" value={`${cx.stands.length} · ${st.contactStands} köprülü`} tone={cx.stands.length ? undefined : "warn"} />
          </>
        )}
        <Fact label="Hatlara ayrılan park yeri" value={`${used} / ${total}`} tone={total > 0 && used >= total ? "warn" : undefined} testId="airport-stands" />
        <Fact label="Saatlik kapasite" value={`${formatNumber(st.passengersPerHour)} yolcu · ${st.movementsPerHour} kalkış + iniş`} testId="airport-capacity" />
        <Fact label="İnebilen uçaklar" value={fits.length ? fits.map((a) => AIRCRAFT[a].name).join(", ") : "yok: pist çok kısa"} tone={fits.length ? undefined : "warn"} testId="airport-fits" />
        {stand && <Fact label="Bu park yeri" value={stand.contact ? "terminale bitişik, köprülü kapı" : `uzak: yolcular otobüsle taşınır, hazırlık ${AIRPORT.remoteStandMinutes} dk uzar`} />}
      </ul>
      {st.problems.length > 0 && (
        <ul className="problems" data-testid="airport-problems">
          {st.problems.map((p) => (
            <li key={p}>
              <Icon name="alert" size={14} /> {p}
            </li>
          ))}
        </ul>
      )}
      {serving.length > 0 ? (
        <div className="chips" data-testid="airport-lines">
          {serving.map((p) => (
            <button key={p.line.id} type="button" className="chip line-chip" onClick={() => session.selectLine(p.line.id)} title="Hattın ayrıntıları">
              <span className="dot" style={{ background: colorOf(p) }} aria-hidden="true" />
              {p.line.name}
            </button>
          ))}
        </div>
      ) : (
        <p className="muted small">Buradan uçuş hattı yok.</p>
      )}
      {terminal !== undefined && <HubInfo id={terminal} />}
      <AirportBoard game={game} cx={cx} airports={airports} />
      {terminal !== undefined && (
        <div className="row wrap">
          <button
            type="button"
            className="btn btn-ghost small"
            onClick={() => {
              session.startLine("air");
              session.addLineStop(terminal);
            }}
            data-testid="stop-new-line-air"
          >
            <Icon name="plane" size={16} /> Buradan uçuş hattı
          </button>
        </div>
      )}
    </>
  );
}
