import type { Flight } from "./AirSystem";

/**
 * Havalimanının kalkış ve varış panosu (Aşama 4.6). Panodaki her satır `AirSystem.day()` tarifesindeki
 * bir uçuştur; durumu oyun saatinin o uçuşun ayrık olaylı benzetimdeki saatleriyle (park yerinden
 * ayrılış, kalkış koşusu, teker koyma, park yerine varış) karşılaştırılmasından gelir. Saf işlevler:
 * tarife ve dakika verilir, satırlar döner.
 */

/** Uçuşun evresi: kapıda bekliyor, taksi ve pist sırası, havada, inişten sonra taksi, park yerinde. */
export type FlightPhase = "gate" | "taxiOut" | "airborne" | "taxiIn" | "arrived";

/** Uçuşun `t` anındaki evresi (`t` uçuşun kendi gününün dakikası). */
export function flightPhase(f: Pick<Flight, "dep" | "takeoff" | "landing" | "arr">, t: number): FlightPhase {
  if (t < f.dep) return "gate";
  if (t < f.takeoff) return "taxiOut";
  if (t < f.landing) return "airborne";
  if (t < f.arr) return "taxiIn";
  return "arrived";
}

export type BoardKind = "dep" | "arr";

export interface BoardRow {
  flight: Flight;
  /** Panonun saati (kalkış panosunda park yerinden ayrılış, varış panosunda park yerine varış): tarife ve gerçekleşen. */
  sched: number;
  expected: number;
  /** Rötar (dk; 0: zamanında). */
  delay: number;
  phase: FlightPhase;
  /** Dünkü tarifeden süren uçuş (saatler bugünün dakikasına çevrilmiştir; eksi olabilir). */
  yesterday: boolean;
}

export interface Board {
  rows: BoardRow[];
  /** Gösterilmeyen (sınırın ötesindeki) bugünkü satırlar. */
  more: number;
}

/** Bir satır biten uçuştan (kalkışta kalkış koşusu, varışta park yerine varış) bu kadar dakika sonra panodan iner. */
export const BOARD_KEEP_MINUTES = 30;

/**
 * Havalimanının (`complex`) panosu, günün `minute`. dakikasında: bitmemiş ya da az önce biten uçuşlar,
 * panonun saatine göre sıralı, en çok `limit` satır. `carry`: dünkü tarifenin uçuşları; gece yarısından
 * sonraya sarkanlar (ör. geç dönüş uçuşu) bugünün panosunda da görünür.
 */
export function airportBoard(today: readonly Flight[], carry: readonly Flight[], complex: number, kind: BoardKind, minute: number, limit = 8): Board {
  const rows: BoardRow[] = [];
  const add = (f: Flight, shift: number) => {
    if ((kind === "dep" ? f.from : f.to) !== complex) return;
    const t = minute + shift;
    const end = kind === "dep" ? f.takeoff : f.arr;
    if (t >= end + BOARD_KEEP_MINUTES) return;
    const sched = kind === "dep" ? f.sched : f.schedArr;
    const expected = kind === "dep" ? f.dep : f.arr;
    rows.push({ flight: f, sched: sched - shift, expected: expected - shift, delay: Math.max(0, expected - sched), phase: flightPhase(f, t), yesterday: shift > 0 });
  };
  for (const f of carry) add(f, 1440);
  for (const f of today) add(f, 0);
  rows.sort((a, b) => a.sched - b.sched || a.flight.line - b.flight.line || (a.flight.no < b.flight.no ? -1 : a.flight.no > b.flight.no ? 1 : 0));
  return { rows: rows.slice(0, limit), more: Math.max(0, rows.length - limit) };
}

/** Panodaki saat: "07.35"; ertesi güne sarkan "01.10 (+1)", dünden kalan "23.50 (dün)". */
export function boardClock(min: number): string {
  const m = Math.round(min);
  const day = Math.floor(m / 1440);
  const r = m - day * 1440;
  const text = `${String(Math.floor(r / 60)).padStart(2, "0")}.${String(r % 60).padStart(2, "0")}`;
  return day > 0 ? `${text} (+${day})` : day < 0 ? `${text} (dün)` : text;
}
