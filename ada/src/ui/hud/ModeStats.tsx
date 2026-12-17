import { useMemo } from "react";
import { getBuildingDef } from "../../game/catalog/buildings";
import { formatFare, formatMoney, formatNumber } from "../../game/economy/economy";
import { AIR } from "../../game/sim/balance";
import { formatDateShort, MONTH_SHORT } from "../../game/sim/calendar";
import { ACCOUNT_LABELS } from "../../game/sim/state";
import { RIDER_FIELDS } from "../../game/sim/TrafficSystem";
import {
  airportRows,
  airTotals,
  modeBudget,
  modeLineTotals,
  modeStations,
  type AirportRow,
  type AirTotals,
  type ModeBudget,
  type ModeLineTotals,
  type ModeStationRow,
  type ModeView,
} from "../../game/sim/transitStats";
import { airportName } from "../../game/transport/airports";
import type { LinePlan } from "../../game/transport/lines";
import { session } from "../../session/GameSession";
import { closeDialog, type SimSnapshot } from "../../store/ui";
import { ColumnChart, LineChart, StatTile } from "../common/charts";
import { SERIES } from "../common/palette";
import { formatFlow, formatShare } from "../format";
import { MODE_SERIES, modeLabel } from "../modes";
import { placeName } from "../places";
import { Row } from "./Panels";
import { Section, ShowButton, signed, useHistory, type Range } from "./statsParts";

/**
 * Ulaşım istatistiklerinin tür bölümleri (Aşama 4.8): tramvay, metro, banliyö, hızlı tren ve hava
 * ulaşımı. Hat ve istasyon değerleri dünkü gün sonu kayıtlarından, yolcu grafiği gün sonu geçmişinden,
 * bütçe ay hesabından (bu ayın tahmini ve kapanmış aylar) gelir.
 */

interface ViewText {
  /** Boş durumda: türün yapılarının İnşa menüsündeki yeri. */
  empty: string;
  /** Ay hesabı kalemlerinin içeriği (koddaki hesapla aynı). */
  budget: string;
}

const RAIL_BUDGET = "İşletme: araç başına günlük gider (personel ve bakım), hattın sefer saatleri kadar. Elektrik: hattın günlük araç-km'si başına.";

const TEXT: Record<ModeView, ViewText> = {
  tram: {
    empty: "Henüz tramvay hattı yok. Tramvay rayı, durakları ve deposu İnşa menüsünün Tramvay bölümünde; hattı Hat aracıyla kur.",
    budget: `${RAIL_BUDGET} Altyapı: tramvay rayı kareleri (köprü dahil), durak, istasyon ve depo bakımı.`,
  },
  metro: {
    empty: "Henüz metro hattı yok. Metro tüneli, istasyonları ve metro deposu İnşa menüsünün Metro bölümünde; hattı Hat aracıyla kur.",
    budget: `${RAIL_BUDGET} Altyapı: metro tüneli kareleri, istasyon, giriş ve depo bakımı.`,
  },
  rail: {
    empty: "Henüz banliyö hattı yok. Banliyö demiryolu, tren istasyonu ve tren deposu İnşa menüsünün Demiryolu bölümünde; hattı Hat aracıyla kur.",
    budget: `${RAIL_BUDGET} Demiryolu kareleri (köprü ve yol üstü geçit dahil), istasyon ve depolar banliyö ile hızlı trenin ortak altyapısıdır: bakımı tek kalemdir ve iki türün netine de katılmaz.`,
  },
  highSpeedRail: {
    empty: "Henüz hızlı tren hattı yok. Hızlı tren yolu, hızlı tren garı ya da şehirlerarası istasyon ve tren deposu İnşa menüsünün Demiryolu bölümünde; hattı Hat aracıyla kur.",
    budget: `${RAIL_BUDGET} Demiryolu kareleri (köprü ve yol üstü geçit dahil), istasyon ve depolar banliyö ile hızlı trenin ortak altyapısıdır: bakımı tek kalemdir ve iki türün netine de katılmaz.`,
  },
  air: {
    empty: "Henüz uçuş hattı yok. Pist, taksi yolu, yolcu terminali, apron park yeri ve kontrol kulesi (ya da hazır bölgesel havalimanı) İnşa menüsünün Havalimanı bölümünde; uçuş hattını Hat aracıyla kur.",
    budget: `Uçuş işletmesi: uçak başına günlük gider (mürettebat, bakım, sigorta; sefer saatleri kadar) ve uçulan kilometre başına yakıt, iniş ve yer hizmeti payı. Havalimanı yolcu geliri: şehirdeki bir havalimanından kalkan ya da oraya inen her yolcu için ${formatFare(AIR.passengerSpend)}. Altyapı: pist ve taksi yolu kareleri ile havalimanı yapılarının bakımı.`,
  },
};

export function ModeStats({ sim, range, mode }: { sim: SimSnapshot; range: Range; mode: ModeView }) {
  const game = session.game;
  const history = useHistory(sim, range);
  const data = useMemo(() => {
    void sim.version;
    if (!game) return null;
    const transit = game.sim.transit;
    const plans = [...transit.plans().values()].filter((p) => p.line.mode === mode).sort((a, b) => a.line.id - b.line.id);
    const stations = mode === "air" ? [] : modeStations(game.world.buildings.values(), mode, transit.stationDay, transit.stationCrowding);
    const flights = mode === "air" ? game.sim.air.lastFlights : [];
    const airports = mode === "air" ? airportRows(game.sim.transport.airports(), flights) : [];
    return { plans, totals: modeLineTotals(plans, transit.lastDay, mode), stations, air: airTotals(flights), airports };
  }, [game, sim.version, mode]);
  if (!game || !data) return null;
  const { plans, totals } = data;
  const key = RIDER_FIELDS[mode];
  const riders = history.map((d) => d[key] ?? 0);
  const reports = sim.reports.slice(-12);
  const past = reports.map((r) => modeBudget(r.account, mode));
  const budget = modeBudget(sim.estimate.projected, mode);
  const seen = plans.length > 0 || riders.some((v) => v > 0) || past.some((b) => b.incomeTotal > 0 || b.expenseTotal > 0) || budget.expenseTotal > 0;
  if (!seen) {
    return (
      <p className="muted small" data-testid={`mode-empty-${mode}`}>
        {TEXT[mode].empty}
      </p>
    );
  }
  const shared = budget.shared.length > 0;
  const labels = history.map((d) => formatDateShort(d.t));
  return (
    <>
      {mode === "air" ? <AirTiles totals={totals} air={data.air} budget={budget} /> : <RailTiles totals={totals} stations={data.stations} budget={budget} />}
      <div className="chart-grid two">
        <LineChart
          title={mode === "air" ? "Uçuş yolcusu" : "Taşınan yolcu"}
          subtitle={mode === "air" ? "gün sonu, uçuşların taşıdığı yolcu" : "gün sonu, hatların taşıdığı yolcu (biniş)"}
          labels={riders.some((v) => v > 0) ? labels : []}
          series={[{ name: modeLabel(mode), color: MODE_SERIES[mode], values: riders.map((v) => Math.round(v)) }]}
          format={(v) => formatNumber(Math.round(v))}
          empty={history.length < 2 ? "İlk gün sonunda kaydedilir." : "Bu aralıkta yolcu yok."}
        />
        <ColumnChart
          title="Aylık gelir ve gider"
          subtitle={shared ? "kapanmış aylar, ₺ · ortak demiryolu bakımı hariç" : "kapanmış aylar, ₺"}
          labels={reports.map((r) => `${MONTH_SHORT[r.month]} ${String(r.year).slice(2)}`)}
          series={[
            { name: "Gelir", color: SERIES[0], values: past.map((b) => Math.round(b.incomeTotal)) },
            { name: "Gider", color: SERIES[1], values: past.map((b) => Math.round(b.expenseTotal)) },
          ]}
          format={(v) => formatMoney(Math.round(v))}
          empty="İlk ay kapandığında burada görünecek."
        />
      </div>
      <Section title="Bu ay · ay sonu tahmini" note={TEXT[mode].budget}>
        <div data-testid={`mode-budget-${mode}`}>
          {budget.income.map((x) => (
            <Row key={x.key} label={ACCOUNT_LABELS[x.key]} value={formatMoney(Math.round(x.value))} tone={x.value > 0 ? "plus" : undefined} />
          ))}
          {budget.expense.map((x) => (
            <Row key={x.key} label={ACCOUNT_LABELS[x.key]} value={formatMoney(Math.round(x.value))} tone={x.value > 0 ? "minus" : undefined} />
          ))}
          <Row label={<strong>Net</strong>} value={<strong>{signed(budget.net)}</strong>} tone={budget.net >= 0 ? "plus" : "minus"} />
          {budget.shared.length > 0 && (
            <div className="kv-shared">
              {budget.shared.map((x) => (
                <Row
                  key={x.key}
                  label={`Ortak gider: ${ACCOUNT_LABELS[x.key].toLocaleLowerCase("tr")} (${x.modes.map(modeLabel).join(" ve ").toLocaleLowerCase("tr")})`}
                  value={formatMoney(Math.round(x.value))}
                  tone="muted"
                />
              ))}
            </div>
          )}
        </div>
      </Section>
      <LinesSection mode={mode} plans={plans} />
      {mode === "air" ? <AirportsSection rows={data.airports} /> : <StationsSection mode={mode} rows={data.stations} />}
    </>
  );
}

function NetTile({ budget }: { budget: ModeBudget }) {
  return (
    <StatTile
      label="Ay sonu neti (tahmin)"
      value={signed(budget.net)}
      sub={budget.shared.length ? "ortak demiryolu bakımı hariç" : "bütün gelir ve giderleriyle"}
      tone={budget.net >= 0 ? "good" : "bad"}
    />
  );
}

function linesSub(t: ModeLineTotals, vehicle: string): string {
  const idle = t.lines - t.working;
  return `${formatNumber(t.vehicles)} ${vehicle}${idle > 0 ? ` · ${formatNumber(idle)} hat çalışmıyor` : ""}`;
}

function RailTiles({ totals, stations, budget }: { totals: ModeLineTotals; stations: readonly ModeStationRow[]; budget: ModeBudget }) {
  const crowded = stations.filter((r) => r.day && r.day.ratio > 1).length;
  return (
    <div className="stat-tiles">
      <StatTile label="Hat" value={formatNumber(totals.lines)} sub={linesSub(totals, "araç")} tone={totals.working < totals.lines ? "warn" : undefined} />
      <StatTile
        label="Dünkü yolcu"
        value={formatFlow(totals.carried)}
        sub={totals.unserved > 0 ? `${formatFlow(totals.unserved)} yolcu binemedi` : "binemeyen yolcu yok"}
        tone={totals.unserved >= 0.5 ? "warn" : undefined}
      />
      <StatTile
        label="İstasyon"
        value={formatNumber(stations.length)}
        sub={crowded > 0 ? `dün ${formatNumber(crowded)} tanesi kapasitesini aştı` : "dün kapasite aşılmadı"}
        tone={crowded > 0 ? "warn" : undefined}
      />
      <NetTile budget={budget} />
    </div>
  );
}

function AirTiles({ totals, air, budget }: { totals: ModeLineTotals; air: AirTotals; budget: ModeBudget }) {
  return (
    <div className="stat-tiles">
      <StatTile label="Uçuş hattı" value={formatNumber(totals.lines)} sub={linesSub(totals, "uçak")} tone={totals.working < totals.lines ? "warn" : undefined} />
      <StatTile label="Dünkü uçuş" value={formatNumber(air.flights)} sub={flightsSub(air)} />
      <StatTile label="Dünkü yolcu" value={formatFlow(air.pax)} sub={air.loadFactor === null ? "uçuş yoktu" : `doluluk ${formatShare(air.loadFactor)}`} />
      <NetTile budget={budget} />
    </div>
  );
}

/** Dünkü uçuşların alt yazısı: kaçının bir ucu harita dışındaki bir şehirde (gidiş ya da dönüş). */
function flightsSub(air: AirTotals): string {
  if (air.flights === 0) return "dün uçuş yoktu";
  if (air.offMap === 0) return "hepsi şehirdeki havalimanları arasında";
  if (air.offMap === air.flights) return "hepsinin bir ucu harita dışında";
  return `${formatNumber(air.offMap)} tanesinin bir ucu harita dışında`;
}

function LinesSection({ mode, plans }: { mode: ModeView; plans: readonly LinePlan[] }) {
  const game = session.game;
  if (!game) return null;
  const transit = game.sim.transit;
  const cost = mode === "air" ? "uçak başına günlük gider ve uçulan kilometre gideri" : "araç gideri ve çekiş elektriği";
  return (
    <Section title="Hatlar" note={`Dünkü değerler: taşınan yolcu, bilet geliri ve işletme gideri (${cost}) gün sonunda hesaplanır. Altyapı bakımı hatlara bölünmez; yukarıdaki ay hesabındadır.`}>
      {plans.length === 0 ? (
        <p className="muted small">Bu türde hat yok.</p>
      ) : (
        <div className="table-wrap">
          <table className="data-table" data-testid={`mode-lines-${mode}`}>
            <thead>
              <tr>
                <th scope="col">Hat</th>
                <th scope="col">Yolcu</th>
                <th scope="col">Kâr / zarar</th>
                <th scope="col">
                  <span className="sr-only">Göster</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {plans.map((p) => {
                const day = transit.lastDay.get(p.line.id);
                return (
                  <tr key={p.line.id}>
                    <td className="wrap">
                      {p.line.name}{" "}
                      <span className="muted small nowrap">
                        · {formatNumber(p.line.vehicles)} {mode === "air" ? "uçak" : "araç"}
                      </span>
                      {!p.ok && (
                        <>
                          {" "}
                          <span className="small nowrap minus">· çalışmıyor</span>
                        </>
                      )}
                    </td>
                    <td className="wrap">
                      {day ? <span className="nowrap">{formatFlow(day.carried)}</span> : "—"}
                      {day && day.unserved > 0 && (
                        <>
                          {" "}
                          <span className="muted small">· {formatFlow(day.unserved)} binemedi</span>
                        </>
                      )}
                    </td>
                    <td className="wrap">
                      {day ? (
                        <>
                          <span className={`nowrap ${day.revenue >= day.cost ? "plus" : "minus"}`}>{signed(day.revenue - day.cost)}</span>{" "}
                          <span className="muted small nowrap">· gelir {formatMoney(Math.round(day.revenue))}</span>{" "}
                          <span className="muted small nowrap">· gider {formatMoney(Math.round(day.cost))}</span>
                        </>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="link-btn"
                        onClick={() => {
                          closeDialog("stats");
                          session.selectLine(p.line.id);
                          session.focusLine(p.line.id);
                        }}
                      >
                        Göster
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
}

const STATION_LIMIT = 12;

function StationsSection({ mode, rows }: { mode: ModeView; rows: readonly ModeStationRow[] }) {
  const game = session.game;
  if (!game) return null;
  const shown = rows.slice(0, STATION_LIMIT);
  return (
    <Section
      title="İstasyonlar"
      note={`Dünkü biniş + iniş (istasyonun bütün hatlarıyla) ve en yoğun saatin istasyon kapasitesine oranı, çoktan aza.${rows.length > shown.length ? ` İlk ${formatNumber(STATION_LIMIT)} istasyon gösteriliyor; toplam ${formatNumber(rows.length)}.` : ""}`}
    >
      {rows.length === 0 ? (
        <p className="muted small">Bu türde istasyon yok.</p>
      ) : (
        <div className="table-wrap">
          <table className="data-table" data-testid={`mode-stations-${mode}`}>
            <thead>
              <tr>
                <th scope="col">İstasyon</th>
                <th scope="col">Dün</th>
                <th scope="col">En yoğun saat</th>
                <th scope="col">
                  <span className="sr-only">Göster</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const b = game.world.buildings.get(r.id);
                return (
                  <tr key={r.id}>
                    <td className="wrap">
                      <span className="nowrap">{placeName(game, r.id)}</span>{" "}
                      {b && <span className="muted small">· {getBuildingDef(b.defId).name.toLocaleLowerCase("tr")}</span>}
                    </td>
                    <td>{r.day ? formatFlow(r.day.flow) : "—"}</td>
                    <td className={r.day && r.day.ratio > 1 ? "wrap minus" : "wrap"}>
                      {r.day ? (
                        <span className="nowrap">
                          {String(r.day.hour).padStart(2, "0")}.00 · {formatShare(r.day.ratio)}
                        </span>
                      ) : (
                        "—"
                      )}
                      {r.crowding > 0 && (
                        <>
                          {" "}
                          <span className="muted small nowrap">· +{formatNumber(r.crowding, 1)} dk</span>
                        </>
                      )}
                    </td>
                    <td>
                      <ShowButton id={r.id} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
}

function AirportsSection({ rows }: { rows: readonly AirportRow[] }) {
  const game = session.game;
  if (!game) return null;
  const airports = game.sim.transport.airports();
  const byId = new Map(airports.map((c) => [c.id, c]));
  return (
    <Section title="Havalimanları" note="Dünkü uçuş kayıtlarından: buradan kalkan ve buraya inen sefer, bu seferlerin yolcusu ve havalimanının yolcu geliri.">
      {rows.length === 0 ? (
        <p className="muted small">Henüz havalimanı yok.</p>
      ) : (
        <div className="table-wrap">
          <table className="data-table" data-testid="mode-airports">
            <thead>
              <tr>
                <th scope="col">Havalimanı</th>
                <th scope="col">Sefer</th>
                <th scope="col">Yolcu</th>
                <th scope="col">
                  <span className="sr-only">Göster</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const cx = byId.get(r.id);
                return (
                  <tr key={r.id}>
                    <td className="wrap">{cx ? airportName(game.world, airports, cx) : placeName(game, r.id)}</td>
                    <td className="wrap">
                      <span className="nowrap">{formatNumber(r.departures)} kalkış</span> <span className="nowrap">· {formatNumber(r.arrivals)} iniş</span>
                    </td>
                    <td className="wrap">
                      <span className="nowrap">{formatFlow(r.pax)}</span>
                      {r.seats > 0 && (
                        <>
                          {" "}
                          <span className="muted small nowrap">· doluluk {formatShare(r.pax / r.seats)}</span>
                        </>
                      )}
                      {r.fees > 0 && (
                        <>
                          {" "}
                          <span className="muted small nowrap">· gelir {formatMoney(Math.round(r.fees))}</span>
                        </>
                      )}
                    </td>
                    <td>
                      <ShowButton id={r.id} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
}
