import type { Game } from "../src/game/game";
import { exportSave, serializeGame } from "../src/game/save/serialize";
import { packHousehold } from "../src/game/sim/serialize";
import type { TransitSaveState } from "../src/game/sim/TransitSystem";
import { isDefaultSchedule, type TransitLine } from "../src/game/transport/lines";

/**
 * Simülasyonun bit düzeyindeki parmak izi: performans iyileştirmelerinin sonucu değiştirmediğini
 * denetlemek için. Her parça ayrı özetlenir; böylece bir fark hangi sistemde olduğunu söyler.
 * Kayan noktalı sayılar bayt bayt özetlenir (yuvarlama yok): sonuç ya birebir aynıdır ya değildir.
 */
export interface Fingerprint {
  minutes: number;
  totals: string;
  money: string;
  households: string;
  employment: string;
  traffic: string;
  trafficSummary: string;
  transit: string;
  save: string;
}

/** FNV-1a (32 bit) — dize ya da bayt dizisi üzerinde, birleştirilebilir. */
class Fnv {
  private h = 0x811c9dc5;
  bytes(b: Uint8Array): this {
    let h = this.h;
    for (let i = 0; i < b.length; i++) {
      h ^= b[i];
      h = Math.imul(h, 0x01000193);
    }
    this.h = h;
    return this;
  }
  text(s: string): this {
    return this.bytes(new TextEncoder().encode(s));
  }
  view(v: ArrayBufferView): this {
    return this.bytes(new Uint8Array(v.buffer, v.byteOffset, v.byteLength));
  }
  hex(): string {
    return (this.h >>> 0).toString(16).padStart(8, "0");
  }
}

const hashText = (s: string): string => new Fnv().text(s).hex();

/**
 * Aşama 4'te kayda eklenen alanlar varsayılan değerlerindeyken parmak izine girmez: fixture Aşama 3
 * kodundan üretildi ve varsayılan ayarlarla oynanan bir kentin sonucunun (kayıt dahil) aynen
 * korunduğunu denetler. Varsayılandan farklı bir değer parmak izini değiştirir.
 */
function phase3View(transit: TransitSaveState): TransitSaveState {
  return {
    ...transit,
    lines: transit.lines.map((l) => {
      if (!isDefaultSchedule(l)) return l;
      const { firstHour: _f, lastHour: _l, nightHeadway: _n, ...rest } = l;
      return rest as TransitLine;
    }),
  };
}

export function fingerprint(g: Game): Fingerprint {
  const sim = g.sim;
  const city = sim.city;
  const households = city.householdsById();
  const a = sim.traffic.assignment();
  const traffic = new Fnv();
  for (const v of a.vol) traffic.view(v);
  for (const v of a.meters) traffic.view(v);
  traffic.view(a.bus).view(a.busMeters);
  for (const l of a.loads) traffic.view(l.ride).view(l.board).view(l.alight);
  traffic.view(a.streamOrigin).view(a.streamRoot).view(a.streamCat).view(a.streamVehicles);
  traffic.text(JSON.stringify(sim.traffic.saveState()));
  // Duvar saati yalnızca görüntü bilgisidir (kayıt anı, hesap hareketinin gerçek zamanı): sıfırlanır.
  const ledger = g.economy.toState();
  ledger.ledger = ledger.ledger.map((t) => ({ ...t, at: 0 }));
  const save = serializeGame(g, null);
  save.savedAt = 0;
  save.economy = ledger;
  if (save.sim?.transit) save.sim.transit = phase3View(save.sim.transit);
  return {
    minutes: sim.time.minutes,
    totals: JSON.stringify(sim.totals),
    money: hashText(JSON.stringify({ money: g.economy.money, account: city.account, ledger })),
    households: hashText(JSON.stringify(households.map(packHousehold))),
    employment: JSON.stringify(sim.employment.totals()),
    traffic: traffic.hex(),
    trafficSummary: JSON.stringify(a.summary),
    transit: hashText(JSON.stringify(phase3View(sim.transit.saveState()))),
    save: hashText(exportSave(save)),
  };
}
