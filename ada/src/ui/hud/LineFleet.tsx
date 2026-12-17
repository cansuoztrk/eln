import { useState } from "react";
import type { AircraftId } from "../../game/catalog/air";
import { RAIL_VEHICLES } from "../../game/catalog/rail";
import { isRailMode, type LineModeId } from "../../game/catalog/transport";
import { BALANCE } from "../../game/economy/balance";
import { formatMoney } from "../../game/economy/economy";
import { fleetChangeCost, maxLineVehicles, vehiclePrice, type LinePlan } from "../../game/transport/lines";
import { session } from "../../session/GameSession";
import { useUI } from "../../store/ui";
import { Icon } from "../common/icons";

/** Hattın satın alınan aracının adı: raylı hatta aracın türü, uçuş hattında "Uçak". */
function fleetUnit(mode: LineModeId): { name: string; word: string } {
  if (mode === "air") return { name: "Uçak", word: "uçak" };
  return { name: isRailMode(mode) ? RAIL_VEHICLES[mode].name : "Araç", word: "araç" };
}

/**
 * Raylı ve uçuş hattının araç sayısı: hat aracında taslağın, hat ayrıntısında alınacak ya da satılacak
 * sayının seçimi. Bedel `lineFleetCost` ile hesaplanır; bu bileşen yalnızca sayıyı seçer.
 */
export function FleetStepper({ mode, value, onChange, testPrefix }: { mode: LineModeId; value: number; onChange: (n: number) => void; testPrefix: string }) {
  const { name, word } = fleetUnit(mode);
  const max = maxLineVehicles(mode);
  return (
    <div className="kv fare">
      <span className="kv-label">{name} sayısı</span>
      <span className="stepper">
        <button type="button" className="icon-btn small" aria-label={`Bir ${word} azalt`} disabled={value <= 1} onClick={() => onChange(value - 1)} data-testid={`${testPrefix}-vehicles-down`}>
          −
        </button>
        <strong data-testid={`${testPrefix}-vehicles`}>{value}</strong>
        <button type="button" className="icon-btn small" aria-label={`Bir ${word} ekle`} disabled={value >= max} onClick={() => onChange(value + 1)} data-testid={`${testPrefix}-vehicles-up`}>
          +
        </button>
      </span>
    </div>
  );
}

/** Aracın alış ve satış bedeli (katalogdan; satışta `BALANCE.vehicleRefund` payı geri alınır). */
export function fleetPriceText(mode: LineModeId, aircraft?: AircraftId): string {
  const price = vehiclePrice(mode, aircraft);
  const { word } = fleetUnit(mode);
  const unit = mode === "air" ? "Uçak" : "Araç";
  return `${unit} başına ${formatMoney(price)}; satılan ${word} başına ${formatMoney(Math.round(price * BALANCE.vehicleRefund))} geri alınır.`;
}

/**
 * Raylı ve uçuş hattının araçları: alınacak ya da satılacak sayı seçilir, bedeli görülür, onaylanınca
 * hatta yazılır. Depo (uçakta ana üsteki apron) yeri, diğer hatların araçları düşülerek hattın o
 * sayıyla çözümünden gelir.
 */
export function FleetEditor({ id, plan }: { id: number; plan: LinePlan }) {
  const line = plan.line;
  const mode = line.mode;
  const air = mode === "air";
  const owned = line.vehicles;
  const [want, setWant] = useState(owned);
  const money = useUI((s) => s.money);
  const unlimited = useUI((s) => s.unlimited);
  const changed = want !== owned;
  const draft = changed ? session.previewLineVehicles(id, want) : null;
  const cost = fleetChangeCost(mode, owned, want, line.aircraft);
  const buying = want > owned;
  const block = buying && draft ? (draft.ok ? session.game?.fleetProblem(draft, want) : draft.problems[0]) : null;
  const short = cost > 0 && !unlimited && cost > money;
  const room = air ? (draft ?? plan).air?.room : (draft ?? plan).rail?.room;
  const { word } = fleetUnit(mode);
  return (
    <div className="fleet-fields" data-testid="line-fleet">
      <FleetStepper mode={mode} value={want} onChange={setWant} testPrefix="fleet" />
      <button type="button" className="btn btn-ghost small" disabled={!plan.needed || plan.needed === want} onClick={() => setWant(Math.min(maxLineVehicles(mode), plan.needed))} data-testid="fleet-vehicles-needed">
        Sefer aralığı için gereken kadar{plan.needed ? ` (${plan.needed})` : ""}
      </button>
      <p className="muted small">
        {fleetPriceText(mode, line.aircraft)}
        {room !== undefined ? (air ? ` Ana üsteki apronda bu hat için ${room} uçaklık park yeri var.` : ` Depolarda bu hat için ${room} araçlık yer var.`) : ""}
      </p>
      {changed && (
        <>
          {(block || short) && (
            <ul className="problems" data-testid="fleet-problems">
              {[block, short ? "Bütçe yetersiz." : null].filter(Boolean).map((p) => (
                <li key={p}>
                  <Icon name="alert" size={14} /> {p}
                </li>
              ))}
            </ul>
          )}
          <div className="row wrap">
            <button type="button" className="btn btn-primary" disabled={!!block || short} onClick={() => session.setLineVehicles(id, want)} data-testid="fleet-apply">
              {buying ? `${want - owned} ${word} al (−${formatMoney(cost)})` : `${owned - want} ${word} sat (+${formatMoney(-cost)})`}
            </button>
            <button type="button" className="btn" onClick={() => setWant(owned)}>
              Vazgeç
            </button>
          </div>
        </>
      )}
    </div>
  );
}
