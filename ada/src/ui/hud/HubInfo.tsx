import { getBuildingDef } from "../../game/catalog/buildings";
import { formatNumber } from "../../game/economy/economy";
import { session } from "../../session/GameSession";
import { useUI } from "../../store/ui";
import { formatFlow, formatMinutes } from "../format";
import { modeLabel } from "../modes";
import { placeName } from "../places";

function Fact({ label, value, testId }: { label: string; value: React.ReactNode; testId?: string }) {
  return (
    <li>
      <span>{label}</span>
      <strong data-testid={testId}>{value}</strong>
    </li>
  );
}

/**
 * Durak, istasyon ya da havalimanı terminali için aktarma bölümü: bulunduğu aktarma merkezi ve türleri,
 * yürüyerek aktarma yapılan komşular (yaya ağındaki süreyle) ve bugünkü aktarmalar. Merkezin yapısı şu
 * anki durak ağından, sayılar bugünkü yolculuk atamasından gelir; atama hat değişikliğinden sonra bir
 * sonraki saatte yenilenir (o zamana dek sayı yazılmaz).
 */
export function HubInfo({ id }: { id: number }) {
  useUI((s) => s.sim?.version);
  useUI((s) => s.worldRevision);
  const game = session.game;
  if (!game) return null;
  const transit = game.sim.transit;
  const found = transit.hubOfBuilding(id);
  const walks = transit.transferWalks(id);
  if (!found && !walks.length) return null;
  const a = game.sim.traffic.peek();
  const k = found && a ? a.hubs.findIndex((h) => h.id === found.hub.id) : -1;
  const load = a && k >= 0 ? a.hubLoads[k] : null;
  const si = a ? a.stopIds.indexOf(id) : -1;
  const here = a && si >= 0 ? a.stopTransfers[si] : 0;
  const plans = [...transit.plans().values()];
  // Yürünen durağın adı (istasyonda türüyle) ve oradan geçen hatlar: neye aktarma yapılabildiği.
  const label = (to: number) => {
    const b = game.world.buildings.get(to);
    const name = placeName(game, to);
    const kind = b ? getBuildingDef(b.defId).name : "";
    const base = kind && kind !== name ? `${name} · ${kind.toLocaleLowerCase("tr")}` : name;
    const lines = plans.filter((p) => p.line.stops.includes(to)).map((p) => p.line.name);
    if (!lines.length) return base;
    const shown = lines.slice(0, 2).join(", ");
    return `${base} (${lines.length > 2 ? `${shown} +${lines.length - 2}` : shown})`;
  };
  return (
    <>
      <h4>Aktarma</h4>
      {found && (
        <ul className="facts" data-testid="hub-info">
          <Fact label="Aktarma merkezi" value={placeName(game, found.hub.anchor)} testId="hub-name" />
          <Fact label="Türler" value={found.hub.modes.map(modeLabel).join(", ")} testId="hub-modes" />
          <Fact label="Merkezdeki hat" value={formatNumber(found.hub.lines.length)} />
          <Fact
            label="Bugün merkezde aktarma"
            value={load ? formatFlow(load.transfers + load.air) : "bir sonraki saatte hesaplanır"}
            testId="hub-transfers"
          />
          {load && load.air > 0 && <Fact label="Uçağa ya da uçaktan geçen" value={formatFlow(load.air)} />}
          {here > 0 && <Fact label="Burada aktarmayla binen" value={formatFlow(here)} testId="hub-boarding" />}
        </ul>
      )}
      {walks.length > 0 && (
        <>
          <p className="muted small facts-lead">Yürüyerek aktarma (yaya yolundan):</p>
          <ul className="facts" data-testid="transfer-walks">
            {walks.slice(0, 6).map((w) => (
              <Fact key={w.id} label={label(w.id)} value={formatMinutes(w.minutes)} />
            ))}
          </ul>
        </>
      )}
    </>
  );
}
