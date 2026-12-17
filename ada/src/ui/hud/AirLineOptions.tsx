import { AIRCRAFT, AIRCRAFT_IDS, VIRTUAL_DESTINATIONS, type AircraftId } from "../../game/catalog/air";
import { getBuildingDef } from "../../game/catalog/buildings";
import { formatFare, formatMoney, formatNumber } from "../../game/economy/economy";
import type { Game } from "../../game/game";
import { airRotations, airTicket, idleAircraftWarning } from "../../game/transport/airLines";
import { airportName, complexOfBuilding } from "../../game/transport/airports";
import { headwayChoices, isStopFor, lineDailyCost, lineFleetCost, maxLineVehicles, type LinePlan } from "../../game/transport/lines";
import { session } from "../../session/GameSession";
import { useUI, type LineDraftState } from "../../store/ui";
import { Icon } from "../common/icons";
import { formatKm, formatMinutes } from "../format";
import { FleetStepper, fleetPriceText } from "./LineFleet";
import { ScheduleFields } from "./ScheduleFields";

/**
 * Uçuş hattının hat aracındaki alanları: uçak türü, ana üs, varış (haritadaki ikinci havalimanı ya da
 * harita dışındaki bir şehir), sefer aralığı ve kalkış saatleri, uçak sayısı ve taslağın çözümü. Bütün
 * sayılar `planAirLine` çözümünden ve katalogdan gelir.
 */

/** Sefer aralığı etiketi: "45 dk", "1,5 sa", "3 sa". */
export function headwayLabel(min: number): string {
  return min < 60 ? `${min} dk` : `${formatNumber(min / 60, 1)} sa`;
}

/** Hattın havalimanı ucunun (terminal ya da hazır havalimanı) adı: bağlı olduğu havalimanının adı. */
export function airportEndName(game: Game, id: number): string {
  const b = game.world.buildings.get(id);
  if (!b) return "Yıkılmış havalimanı";
  const list = game.sim.transport.airports();
  const cx = complexOfBuilding(list, id);
  return cx ? airportName(game.world, list, cx) : `${getBuildingDef(b.defId).name} (havalimanına bağlı değil)`;
}

/** Uçak türünün kısa özeti (katalogdan; hepsi simülasyonda kullanılır). */
export function aircraftFacts(id: AircraftId): string {
  const a = AIRCRAFT[id];
  return `${a.seats} koltuk · ${formatNumber(a.rangeKm)} km menzil · en az ${formatNumber(a.minRunwayM)} m pist`;
}

/** Bilet (₺): ücret 100 km başınadır, en az 100 km sayılır. */
export function airTicketText(fare: number, km: number): string {
  return formatFare(Math.round(airTicket(fare, km) * 100) / 100);
}

/** Uçak türü seçimi (hat aracında ve hat ayrıntısında). */
export function AircraftChoice({ value, onChange, testPrefix, disabled }: { value: AircraftId; onChange: (id: AircraftId) => void; testPrefix: string; disabled?: (id: AircraftId) => string | null }) {
  return (
    <div className="aircraft-list" role="group" aria-label="Uçak türü">
      {AIRCRAFT_IDS.map((id) => {
        const why = disabled?.(id) ?? null;
        return (
          <button key={id} type="button" className={value === id ? "on" : ""} aria-pressed={value === id} disabled={!!why && value !== id} title={why ?? undefined} onClick={() => value !== id && onChange(id)} data-testid={`${testPrefix}-aircraft-${id}`}>
            <strong>{AIRCRAFT[id].name}</strong>
            <small>{aircraftFacts(id)}</small>
          </button>
        );
      })}
    </div>
  );
}

/** Filo değişikliğinin okunur özeti: "2 uçak alınacak", "1 uçak satılacak", tür değişiminde ikisi birden. */
function fleetChangeLabel(from: { vehicles: number; aircraft?: AircraftId }, to: { vehicles: number; aircraft: AircraftId }): string {
  const name = (a?: AircraftId) => (a ? AIRCRAFT[a].name.toLocaleLowerCase("tr") : "uçak");
  if (from.vehicles > 0 && from.aircraft !== to.aircraft) return `${from.vehicles} ${name(from.aircraft)} satılacak, ${to.vehicles} ${name(to.aircraft)} alınacak`;
  const d = to.vehicles - from.vehicles;
  return d >= 0 ? `${d} uçak alınacak` : `${-d} uçak satılacak`;
}

export function AirLineFields({ d, plan, color }: { d: LineDraftState; plan: LinePlan | null; color: string }) {
  const money = useUI((s) => s.money);
  const unlimited = useUI((s) => s.unlimited);
  const game = session.game;
  if (!game) return null;
  const transit = game.sim.transit;
  const cur = d.editing !== null ? transit.lineOf(d.editing) : null;
  const aircraft: AircraftId = d.aircraft ?? "turboprop";
  const a = AIRCRAFT[aircraft];
  const offMap = d.virtual !== null;
  const complete = d.stops.length === (offMap ? 1 : 2);
  const ok = !!plan?.ok && !!plan.air;
  const air = plan?.air ?? null;
  const owned = { vehicles: cur?.vehicles ?? 0, aircraft: cur?.aircraft };
  const target = { vehicles: d.vehicles, aircraft };
  const fleetCost = lineFleetCost("air", owned, target);
  const buying = d.vehicles > owned.vehicles || owned.aircraft !== aircraft;
  const fleetBlock = ok && buying && plan ? game.fleetProblem(plan, d.vehicles) : null;
  const short = fleetCost > 0 && !unlimited && fleetCost > money;
  const fare = transit.fares.air;
  const rotations = ok && plan ? airRotations(plan) : 0;
  const firstInRange = VIRTUAL_DESTINATIONS.find((v) => v.km <= a.rangeKm) ?? null;
  const noAirports = !d.stops.length && ![...game.world.buildings.values()].some((b) => isStopFor("air", b.defId));
  const stopRow = (k: number, label: string) => {
    const id = d.stops[k];
    return (
      <li key={k}>
        <span className="stop-num" style={{ background: color }}>
          {k + 1}
        </span>
        <span className="grow">
          <small className="muted">{label} · </small>
          {id !== undefined ? airportEndName(game, id) : <span className="muted">haritada seç</span>}
        </span>
        {id !== undefined && (
          <button type="button" className="icon-btn small" aria-label={`${label} havalimanını çıkar`} title="Havalimanını çıkar" onClick={() => session.removeLineStop(k)} data-testid={`air-stop-remove-${k}`}>
            <Icon name="close" size={14} />
          </button>
        )}
      </li>
    );
  };
  return (
    <>
      <div>
        <span className="muted small">Uçak türü</span>
        <AircraftChoice value={aircraft} onChange={(id) => session.updateLineDraft({ aircraft: id })} testPrefix="draft" />
      </div>
      <ol className="stop-list" aria-label="Havalimanları" data-testid="air-stops">
        {stopRow(0, "Ana üs")}
        {!offMap && stopRow(1, "Varış")}
      </ol>
      {noAirports && (
        <p className="muted small" data-testid="line-no-stops">
          Haritada henüz havalimanı yok.{" "}
          <button type="button" className="link-btn" onClick={() => session.openCategory("air")}>
            Kurmak için yapılara bak
          </button>
        </p>
      )}
      <div className="row wrap air-dest">
        <span className="muted small">Varış</span>
        <div className="segmented" role="group" aria-label="Varış">
          <button type="button" className={!offMap ? "on" : ""} aria-pressed={!offMap} onClick={() => session.setAirDestination(null)} data-testid="air-dest-map">
            Haritada
          </button>
          <button type="button" className={offMap ? "on" : ""} aria-pressed={offMap} disabled={!firstInRange} onClick={() => !offMap && firstInRange && session.setAirDestination(firstInRange.id)} data-testid="air-dest-virtual">
            Harita dışında
          </button>
        </div>
      </div>
      {offMap && (
        <>
          <div className="chips choose" role="group" aria-label="Harita dışındaki varış">
            {VIRTUAL_DESTINATIONS.map((v) => {
              const far = v.km > a.rangeKm;
              const on = d.virtual === v.id;
              return (
                <button
                  key={v.id}
                  type="button"
                  className={`chip${on ? " on" : ""}`}
                  aria-pressed={on}
                  disabled={far && !on}
                  title={far ? `${a.name} menzilinin dışında (menzil ${formatNumber(a.rangeKm)} km)` : undefined}
                  onClick={() => session.setAirDestination(v.id)}
                  data-testid={`draft-virtual-${v.id}`}
                >
                  {v.name} · {formatNumber(v.km)} km
                </button>
              );
            })}
          </div>
          <p className="muted small">Harita dışındaki şehirler kurulmaz: yalnızca uçuşun uzaklığını, süresini ve yolcuların oraya gitme payını belirler.</p>
        </>
      )}
      <div>
        <span className="muted small">Sefer aralığı (ana üsten kalkış)</span>
        <div className="chips choose" role="group" aria-label="Sefer aralığı">
          {headwayChoices("air").map((h) => (
            <button key={h} type="button" className={`chip${d.headway === h ? " on" : ""}`} aria-pressed={d.headway === h} onClick={() => session.updateLineDraft({ headway: h })} data-testid={`draft-headway-${h}`}>
              {headwayLabel(h)}
            </button>
          ))}
        </div>
      </div>
      <ScheduleFields value={d} onChange={(patch) => session.updateLineDraft(patch)} testPrefix="draft" air />
      <div className="fleet-fields">
        <FleetStepper mode="air" value={d.vehicles} onChange={(n) => session.updateLineDraft({ vehicles: n })} testPrefix="draft" />
        <button
          type="button"
          className="btn btn-ghost small"
          disabled={!plan?.needed || plan.needed === d.vehicles}
          onClick={() => plan?.needed && session.updateLineDraft({ vehicles: Math.min(maxLineVehicles("air"), plan.needed) })}
          data-testid="draft-vehicles-needed"
        >
          Sefer aralığı için gereken kadar{plan?.needed ? ` (${plan.needed})` : ""}
        </button>
        <p className="muted small">
          {fleetPriceText("air", aircraft)}
          {air ? ` Ana üsteki apronda bu hat için ${air.room} uçaklık park yeri var.` : ""}
        </p>
      </div>
      {ok && plan && air ? (
        <ul className="stat-lines" data-testid="line-preview">
          <li>
            <span>Uçuş</span>
            <strong data-testid="line-preview-route">
              {formatKm(air.km * 1000)} · gidiş {formatMinutes(air.blockOut)} · dönüş {formatMinutes(air.blockBack)}
            </strong>
          </li>
          <li>
            <span>Bir tur (tarife)</span>
            <strong>{formatMinutes(plan.cycle)}</strong>
          </li>
          <li>
            <span>Uçan uçak</span>
            <strong data-testid="line-preview-operating">
              {plan.vehicles} / gereken {plan.needed}
            </strong>
          </li>
          <li>
            <span>Etkin sefer aralığı</span>
            <strong data-testid="line-preview-headway">{formatMinutes(plan.headway)}</strong>
          </li>
          <li>
            <span>Günde</span>
            <strong data-testid="line-preview-flights">
              {rotations} gidiş + {rotations} dönüş uçuşu
            </strong>
          </li>
          <li>
            <span>Günlük koltuk (iki yön)</span>
            <strong>{formatNumber(2 * rotations * a.seats)}</strong>
          </li>
          <li>
            <span>Bilet</span>
            <strong data-testid="line-preview-ticket">{airTicketText(fare, air.km)}</strong>
          </li>
          <li>
            <span>İşletme gideri</span>
            <strong>{formatMoney(Math.round(lineDailyCost(plan)))}/gün</strong>
          </li>
          {fleetCost !== 0 && (
            <li>
              <span>{fleetChangeLabel(owned, target)}</span>
              <strong className={fleetCost > 0 ? "minus" : "plus"} data-testid="line-preview-fleet-cost">
                {fleetCost > 0 ? "−" : "+"}
                {formatMoney(Math.abs(fleetCost))}
              </strong>
            </li>
          )}
        </ul>
      ) : complete && plan ? (
        <ul className="problems" data-testid="line-problems">
          {plan.problems.map((p) => (
            <li key={p}>
              <Icon name="alert" size={14} />
              {p}
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted small" data-testid="line-tip">
          {!d.stops.length ? "Haritada ana üs olacak havalimanına tıkla: hattın uçakları onun apronunda park eder." : "Haritada varış havalimanına tıkla ya da harita dışı bir şehir seç."}
        </p>
      )}
      {ok && plan && (plan.warnings.length > 0 || fleetBlock || short) && (
        <ul className="problems warn" data-testid="line-warnings">
          {[
            ...(fleetBlock ? [fleetBlock] : []),
            ...(short ? ["Bütçe yetersiz: uçakları almaya para yetmiyor."] : []),
            // Uçak alımı engellendiyse "apronda yer yok" uyarısı aynı şeyi yineler.
            ...plan.warnings.filter((w) => !fleetBlock || w !== idleAircraftWarning(plan.fleet ?? 0, d.vehicles)),
          ].map((p) => (
            <li key={p}>
              <Icon name="alert" size={14} />
              {p}
            </li>
          ))}
        </ul>
      )}
      <div className="row wrap">
        <button type="button" className="btn btn-primary" disabled={!ok || !!fleetBlock || short} onClick={() => session.commitLine()} data-testid="line-commit">
          <Icon name="check" />
          {d.editing !== null ? "Kaydet" : "Hattı kur"}
        </button>
        <button type="button" className="btn" disabled={!d.stops.length} onClick={() => session.undoLineStep()} title="Son adımı geri al (Esc)">
          Geri al
        </button>
        <button type="button" className="btn btn-ghost" onClick={() => session.discardLine()}>
          Vazgeç
        </button>
      </div>
      <p className="muted small">Bilet ücreti (100 km başına) ve hat listesi Ulaşım panelinde.</p>
    </>
  );
}
