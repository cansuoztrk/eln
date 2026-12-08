import { RAIL_VEHICLES, type RailModeId } from "../../game/catalog/rail";
import { BALANCE } from "../../game/economy/balance";
import { formatMoney } from "../../game/economy/economy";
import { MAX_LINE_VEHICLES } from "../../game/transport/lines";

/**
 * Raylı hattın araç sayısı: hat aracında taslağın, hat ayrıntısında alınacak ya da satılacak
 * sayının seçimi. Bedel `fleetChangeCost` ile hesaplanır; bu bileşen yalnızca sayıyı seçer.
 */
export function FleetStepper({ mode, value, onChange, testPrefix }: { mode: RailModeId; value: number; onChange: (n: number) => void; testPrefix: string }) {
  const name = RAIL_VEHICLES[mode].name;
  return (
    <div className="kv fare">
      <span className="kv-label">{name} sayısı</span>
      <span className="stepper">
        <button type="button" className="icon-btn small" aria-label="Bir araç azalt" disabled={value <= 1} onClick={() => onChange(value - 1)} data-testid={`${testPrefix}-vehicles-down`}>
          −
        </button>
        <strong data-testid={`${testPrefix}-vehicles`}>{value}</strong>
        <button type="button" className="icon-btn small" aria-label="Bir araç ekle" disabled={value >= MAX_LINE_VEHICLES} onClick={() => onChange(value + 1)} data-testid={`${testPrefix}-vehicles-up`}>
          +
        </button>
      </span>
    </div>
  );
}

/** Aracın alış ve satış bedeli (katalogdan; satışta `BALANCE.vehicleRefund` payı geri alınır). */
export function fleetPriceText(mode: RailModeId): string {
  const price = RAIL_VEHICLES[mode].price;
  return `Araç başına ${formatMoney(price)}; satılan araç başına ${formatMoney(Math.round(price * BALANCE.vehicleRefund))} geri alınır.`;
}
