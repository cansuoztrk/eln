import { ALL_LINE_MODES, isRailMode } from "../src/game/catalog/transport";
import type { Game } from "../src/game/game";
import type { AssignmentSummary } from "../src/game/sim/TrafficSystem";
import { exportSave, serializeGame, type SaveGame } from "../src/game/save/serialize";
import { TRANSIT } from "../src/game/sim/balance";
import { packHousehold } from "../src/game/sim/serialize";
import { PHASE4_ACCOUNT_KEYS, type MonthAccount } from "../src/game/sim/state";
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
 * Aşama 4'te kayda eklenen alanlar varsayılan değerlerindeyken parmak izine girmez: fixture'ın
 * senaryoları ray ve havalimanı kullanmaz, kaydın o kısmı Aşama 3 biçiminde kalır. Böylece kayda
 * varsayılan değerli yeni bir alan eklemek fixture'ı yeniden üretmeyi gerektirmez; varsayılandan
 * farklı bir değer parmak izini değiştirir.
 */
function phase3View(transit: TransitSaveState): TransitSaveState {
  const fares: Record<string, number> = { ...transit.fares };
  for (const m of ALL_LINE_MODES) if ((isRailMode(m) || m === "air") && fares[m] === TRANSIT.defaultFare[m]) delete fares[m];
  const out: TransitSaveState = {
    ...transit,
    fares: fares as TransitSaveState["fares"],
    lines: transit.lines.map((line) => {
      let l: Record<string, unknown> = { ...line };
      if (isDefaultSchedule(line)) {
        const { firstHour: _f, lastHour: _l, nightHeadway: _n, ...rest } = l;
        l = rest;
      }
      if (line.vehicles === 0) delete l.vehicles;
      return l as unknown as TransitLine;
    }),
  };
  // İstasyon kayıtları (Aşama 4) istasyon yokken boştur.
  if (!out.stationCrowding?.length) delete out.stationCrowding;
  if (!out.stationDay?.length) delete out.stationDay;
  return out;
}

/** Aşama 4'ün ay hesabı kalemleri sıfırken görünmez (Aşama 3 hesabıyla aynı biçim). */
function phase3Account(a: MonthAccount): MonthAccount {
  const out: Record<string, number> = { ...a };
  for (const k of PHASE4_ACCOUNT_KEYS) if (out[k] === 0) delete out[k];
  return out as unknown as MonthAccount;
}

/** Kayıt: Aşama 4 alanları varsayılandayken (ray yok, kalemler sıfır) Aşama 3 kaydıyla aynı. */
function phase3Save(save: SaveGame): void {
  const w = save.world as unknown as Record<string, unknown>;
  const keys = ["track", "trackLink", "trackBridge", "tunnel", "tunnelLink"] as const;
  if (keys.every((k) => !(w[k] as Uint8Array | undefined)?.some((v) => v !== 0))) {
    for (const k of keys) delete w[k];
    save.version = 3;
  }
  if (save.sim) {
    save.sim.account = phase3Account(save.sim.account);
    save.sim.reports = save.sim.reports.map((r) => ({ ...r, account: phase3Account(r.account) }));
    if (save.sim.transit) save.sim.transit = phase3View(save.sim.transit);
    // Uçuş kayıtları (Aşama 4.6) uçuş hattı yokken boştur.
    if (save.sim.air && !save.sim.air.flights.length) delete save.sim.air;
  }
}

/** Trafik özeti: Aşama 4.6'nın "Havalimanı" yolculuk amacı sıfırken görünmez (Aşama 3'ün altı amacı). */
function phase3Summary(summary: AssignmentSummary): AssignmentSummary {
  const p = summary.byPurpose;
  return p.length > 6 && p.slice(6).every((v) => v === 0) ? { ...summary, byPurpose: p.slice(0, 6) } : summary;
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
  phase3Save(save);
  return {
    minutes: sim.time.minutes,
    totals: JSON.stringify(sim.totals),
    money: hashText(JSON.stringify({ money: g.economy.money, account: phase3Account(city.account), ledger })),
    households: hashText(JSON.stringify(households.map(packHousehold))),
    employment: JSON.stringify(sim.employment.totals()),
    traffic: traffic.hex(),
    trafficSummary: JSON.stringify(phase3Summary(a.summary)),
    transit: hashText(JSON.stringify(phase3View(sim.transit.saveState()))),
    save: hashText(exportSave(save)),
  };
}
