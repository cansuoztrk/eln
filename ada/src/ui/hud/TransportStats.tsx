import { useMemo } from "react";
import { getBuildingDef } from "../../game/catalog/buildings";
import { MODES } from "../../game/catalog/transport";
import { formatMoney, formatNumber } from "../../game/economy/economy";
import { TRANSIT, type TravelerProfile } from "../../game/sim/balance";
import { formatDateShort } from "../../game/sim/calendar";
import { LEVEL_NAMES, levelOf, MODE_KEYS, MODE_NAMES, PURPOSE_NAMES, PURPOSES } from "../../game/sim/TrafficSystem";
import { busiestStations, crowdedStationCount, hubRows, journeyStats, MODE_VIEWS, riderSeries, type ModeView } from "../../game/sim/transitStats";
import { session } from "../../session/GameSession";
import { closeDialog, useUI, type SimSnapshot, type TransportView } from "../../store/ui";
import { LineChart, SegmentedBar, StatTile } from "../common/charts";
import { Icon } from "../common/icons";
import { SERIES } from "../common/palette";
import { MODE_ICON, MODE_SERIES, MODE_VIEW_LABELS, modeLabel } from "../modes";
import { formatFlow, formatMinutes } from "../format";
import { placeName } from "../places";
import { pct, Row } from "./Panels";
import { ModeStats } from "./ModeStats";
import { Section, ShowButton, signed, useHistory, useSelectedTabInView, type Range } from "./statsParts";

/**
 * Şehir istatistiklerinin Ulaşım sekmesi. Alt bölümler: genel bakış (yollar, trafik, hatlar), tür
 * bölümleri (tramvay, metro, banliyö, hızlı tren, hava ulaşımı: `ModeStats`), aktarma merkezleri
 * (merkezler, en yoğun istasyonlar) ve toplam yolculuk (ana tür, aktarma, tercih profilleri, amaçlar).
 * Değerler bugünkü yolculuk atamasından, dünkü hat ve istasyon kayıtlarından, gün sonu geçmişinden ve
 * ay hesabından gelir.
 */

const VIEWS: { id: TransportView; label: string }[] = [
  { id: "overview", label: "Genel bakış" },
  ...MODE_VIEWS.map((id) => ({ id, label: MODE_VIEW_LABELS[id] })),
  { id: "hubs", label: "Aktarma merkezleri" },
  { id: "journeys", label: "Toplam yolculuk" },
];

const isModeView = (v: TransportView): v is ModeView => (MODE_VIEWS as readonly string[]).includes(v);

export function TransportTab({ sim, range }: { sim: SimSnapshot; range: Range }) {
  const view = useUI((s) => s.statsTransport);
  const rowRef = useSelectedTabInView(view);
  return (
    <>
      <div ref={rowRef} className="subtabs" role="tablist" aria-label="Ulaşım bölümleri">
        {VIEWS.map((v) => (
          <button
            key={v.id}
            type="button"
            role="tab"
            aria-selected={view === v.id}
            className={`chip${view === v.id ? " on" : ""}`}
            onClick={() => useUI.setState({ statsTransport: v.id })}
            data-testid={`transport-view-${v.id}`}
          >
            {v.label}
          </button>
        ))}
      </div>
      <div data-testid={`transport-view-panel-${view}`}>
        {view === "journeys" ? (
          <JourneysView sim={sim} range={range} />
        ) : view === "hubs" ? (
          <HubsView sim={sim} />
        ) : isModeView(view) ? (
          <ModeStats sim={sim} range={range} mode={view} />
        ) : (
          <OverviewView sim={sim} range={range} />
        )}
      </div>
    </>
  );
}

/** Bir yol kesimini haritada göster: pencere kapanır, kesim seçilir ve kamera ona gider. */
function ShowRoadButton({ section }: { section: number }) {
  return (
    <button
      type="button"
      className="link-btn"
      onClick={() => {
        const g = session.game;
        if (!g) return;
        const tiles = g.sim.transport.graph.tilesOf(section);
        const mid = tiles[Math.floor(tiles.length / 2)];
        closeDialog("stats");
        session.selectRoad(mid);
        session.focusTile(mid);
      }}
    >
      Göster
    </button>
  );
}

/** Genel bakış: yolculuklar, yol trafiği, hatlar ve karşılanamayan yolculuklar (Aşama 3 içeriği). */
function OverviewView({ sim, range }: { sim: SimSnapshot; range: Range }) {
  const clock = useUI((s) => s.clock);
  const hour = Math.floor(clock / 60) % 24;
  const game = session.game;
  const traffic = game?.sim.traffic;
  const history = useHistory(sim, range);
  const view = useMemo(() => {
    void sim.version;
    if (!game || !traffic) return null;
    const busiest = traffic.busiest(8);
    const plans = [...game.sim.transit.plans().values()];
    return { overview: traffic.overview(hour), busiest, plans };
  }, [game, traffic, sim.version, hour]);
  if (!game || !traffic || !view) return null;
  const o = view.overview;
  const s = o.summary;
  const labels = history.map((d) => formatDateShort(d.t));
  const riders = riderSeries(history);
  const transit = game.sim.transit;
  return (
    <>
      <div className="stat-tiles">
        <StatTile label="Günlük kişi yolculuğu" value={formatNumber(Math.round(o.trips))} sub={`${formatNumber(Math.round(o.vehicleTrips))} yol araç seferi`} />
        <StatTile label="Ortalama yolculuk" value={o.trips > 0 ? `${formatNumber(o.avgMinutes, 1)} dk` : "—"} sub="kapıdan kapıya, bugünkü şehir" />
        <StatTile label="Toplu taşıma payı" value={o.trips > 0 ? pct(o.transitShare, 1) : "—"} sub={`${formatNumber(Math.round(o.byMode.transit))} yolculuk`} />
        <StatTile
          label={`Tıkalı yol payı (saat ${String(hour).padStart(2, "0")}.00)`}
          value={o.current.vehicleKm > 0 ? pct(o.current.congested) : "—"}
          sub={o.current.vehicleKm > 0 ? `ortalama hız ${formatNumber(o.current.avgSpeed, 0)} km/sa` : "yolda araç yok"}
          tone={o.current.congested > 0.2 ? "warn" : undefined}
        />
      </div>
      <div className="chart-grid">
        <SegmentedBar
          title="Bugün ulaşım biçimine göre yolculuk"
          parts={MODE_KEYS.map((m, i) => ({ name: MODE_NAMES[m], value: Math.round(o.byMode[m]), color: SERIES[i] }))}
          unit="yolculuk"
        />
        <SegmentedBar title="Bugün amaca göre yolculuk (tek yön)" parts={PURPOSES.map((p, i) => ({ name: PURPOSE_NAMES[p], value: Math.round(s.byPurpose[i]) }))} unit="yolculuk" />
        <LineChart
          title="Yolculuk"
          subtitle="gün sonu, kişi yolculuğu"
          labels={labels}
          series={MODE_KEYS.map((m, i) => ({ name: MODE_NAMES[m], color: SERIES[i], values: history.map((d) => d[m]) }))}
          format={(v) => formatNumber(Math.round(v))}
          empty="İlk gün sonunda kaydedilir."
        />
        <LineChart
          title="Ortalama yolculuk süresi"
          subtitle="gün sonu, dakika"
          labels={labels}
          series={[{ name: "Ortalama süre", color: SERIES[0], values: history.map((d) => d.avgMinutes) }]}
          format={(v) => `${formatNumber(v, 1)} dk`}
          empty="İlk gün sonunda kaydedilir."
        />
        <LineChart
          title="Tıkanıklık"
          subtitle="gün sonu, tıkalı yolda geçen araç-km payı"
          labels={labels}
          series={[{ name: "Tıkalı pay", color: SERIES[1], values: history.map((d) => d.congested * 100) }]}
          format={(v) => `%${formatNumber(v, 1)}`}
          empty="İlk gün sonunda kaydedilir."
        />
        <LineChart
          title="Ortalama hız"
          subtitle="gün sonu, km/sa"
          labels={labels}
          series={[{ name: "Ortalama hız", color: SERIES[2], values: history.map((d) => d.avgSpeed) }]}
          format={(v) => `${formatNumber(v, 0)} km/sa`}
          empty="İlk gün sonunda kaydedilir."
        />
        <LineChart
          title="Toplu taşıma yolcusu"
          subtitle="gün sonu, hatların taşıdığı yolcu (aktarmalı yolcu bindiği her hatta sayılır)"
          labels={riders.length ? labels : []}
          series={riders.map((r) => ({ name: modeLabel(r.mode), color: MODE_SERIES[r.mode], values: r.values.map((v) => Math.round(v)) }))}
          format={(v) => formatNumber(Math.round(v))}
          empty={history.length < 2 || riders.length ? "İlk gün sonunda kaydedilir." : "Henüz toplu taşıma yolcusu yok."}
        />
      </div>
      <Section title="En yoğun yollar" note="Günlük araç, iki yönün toplamı. En yoğun saat: o kesimin en dolu saatindeki akım/kapasite oranı.">
        {view.busiest.length === 0 ? (
          <p className="muted small">Henüz yolda araç yok.</p>
        ) : (
          <div className="table-wrap">
            <table className="data-table" data-testid="busiest-roads">
              <thead>
                <tr>
                  <th scope="col">Yol</th>
                  <th scope="col">Günlük araç</th>
                  <th scope="col">En yoğun saat</th>
                  <th scope="col">
                    <span className="sr-only">Göster</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {view.busiest.map((r) => (
                  <tr key={r.section}>
                    <td>{r.label}</td>
                    <td>{formatNumber(Math.round(r.daily))}</td>
                    <td>
                      {pct(r.peakRatio)} · {LEVEL_NAMES[levelOf(r.peakRatio)]}
                    </td>
                    <td>
                      <ShowRoadButton section={r.section} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
      <Section title="Hatlar" note="Dünkü değerler: binen ve taşınan yolcu, bilet geliri ve işletme gideri gün sonunda hesaplanır.">
        {view.plans.length === 0 ? (
          <p className="muted small">Henüz hat yok.</p>
        ) : (
          <div className="table-wrap">
            <table className="data-table" data-testid="stats-lines">
              <thead>
                <tr>
                  <th scope="col">Hat</th>
                  <th scope="col">Yolcu</th>
                  <th scope="col">Gelir</th>
                  <th scope="col">Gider</th>
                  <th scope="col">Kâr / zarar</th>
                  <th scope="col">
                    <span className="sr-only">Göster</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {view.plans.map((p) => {
                  const day = transit.lastDay.get(p.line.id);
                  return (
                    <tr key={p.line.id}>
                      <td>
                        {p.line.name}
                        <span className="muted small">
                          {" "}
                          · {MODES[p.line.mode].name.toLocaleLowerCase("tr")}
                          {p.ok ? "" : " · çalışmıyor"}
                        </span>
                      </td>
                      <td>{day ? formatNumber(Math.round(day.carried)) : "—"}</td>
                      <td>{day ? formatMoney(Math.round(day.revenue)) : "—"}</td>
                      <td>{day ? formatMoney(Math.round(day.cost)) : "—"}</td>
                      <td className={day ? (day.revenue >= day.cost ? "plus" : "minus") : ""}>{day ? signed(day.revenue - day.cost) : "—"}</td>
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
      <Section title="Karşılanamayan yolculuklar" note="Bugünkü şehre göre: yol, yürüme ya da hatla ulaşılamayan hedefler ve kapasitesi dolu okul, hastane ve ziyaret yerleri.">
        <Row label="Yapılamayan yolculuk (yol ya da hat yok)" value={formatNumber(Math.round(o.unreachable))} tone={o.unreachable > 0 ? "warn" : undefined} />
        <Row label="Süre sınırında hedef yok (alışveriş, eğlence, gezi)" value={formatNumber(Math.round(o.noDestination))} tone={o.noDestination > 0 ? "warn" : undefined} />
        <Row label="Okula yerleşemeyen öğrenci" value={formatNumber(Math.round(s.schoolUnplaced))} tone={s.schoolUnplaced > 0 ? "warn" : undefined} />
        <Row label="Hastanede karşılanamayan başvuru" value={formatNumber(Math.round(s.patientsUnserved))} tone={s.patientsUnserved > 0 ? "warn" : undefined} />
        <Row label="Kapasite dolu, geri dönen ziyaretçi" value={formatNumber(Math.round(s.visitorsTurnedAway))} tone={s.visitorsTurnedAway > 0 ? "warn" : undefined} />
      </Section>
    </>
  );
}


// ───────────────────────── Toplam yolculuk ─────────────────────────

/** Bir tercih profilinin ağırlıkları: simülasyonun kullandığı değerler (`balance.ts` → `TRAVELERS`). */
function profileWeights(p: TravelerProfile): string {
  const x = (v: number) => `×${formatNumber(v, 2)}`;
  return `dakikası ${formatNumber(p.valueOfTime, 2)} ₺ · bekleme ${x(p.wait)} · yürüme ${x(p.walk)} · aktarma ${x(p.transfer)} · kalabalık ${x(p.crowd)} · konfor ${x(p.comfort)} · güvenilirlik ${x(p.reliability)}`;
}

function JourneysView({ sim, range }: { sim: SimSnapshot; range: Range }) {
  const game = session.game;
  const history = useHistory(sim, range);
  const data = useMemo(() => {
    void sim.version;
    if (!game) return null;
    const summary = game.sim.traffic.assignment().summary;
    return { summary, st: journeyStats(summary) };
  }, [game, sim.version]);
  if (!game || !data) return null;
  const { summary: s, st } = data;
  const has = st.transit > 0;
  const labels = history.map((d) => formatDateShort(d.t));
  const recorded = history.some((d) => d.transfers !== undefined);
  const purposes = st.purposes.filter((p) => p.trips > 0 || p.unreachable > 0);
  return (
    <>
      <div className="stat-tiles">
        <StatTile label="Toplu taşıma yolculuğu" value={formatNumber(Math.round(2 * st.transit))} sub="gidiş + dönüş, bugünkü şehir" />
        <StatTile label="Aktarmalı yolculuk" value={has ? pct(st.transferShare, 1) : "—"} sub={has ? `yolculuk başına ${formatNumber(st.transfersPerTrip, 2)} aktarma` : "toplu taşıma yolculuğu yok"} />
        <StatTile label="Birden çok tür" value={has ? pct(st.multimodalShare, 1) : "—"} sub="aynı yolculukta ör. otobüs + metro" />
        <StatTile
          label="Yapılamayan yolculuk"
          value={formatNumber(Math.round(2 * s.unreachable))}
          sub="gidiş + dönüş; yol, yürüme ya da hat yok"
          tone={s.unreachable > 0 ? "warn" : undefined}
        />
      </div>
      <div className="chart-grid">
        <SegmentedBar
          title="Toplu taşıma, ana türe göre (tek yön)"
          parts={st.mainModes.map((r) => ({ name: modeLabel(r.mode), value: Math.round(r.trips), color: MODE_SERIES[r.mode] }))}
          unit="yolculuk"
        />
        <LineChart
          title="Aktarma"
          subtitle="gün sonu, hat değiştirme sayısı (gidiş + dönüş)"
          labels={recorded ? labels : []}
          series={[{ name: "Aktarma", color: SERIES[0], values: history.map((d) => (d.transfers === undefined ? null : Math.round(d.transfers))) }]}
          format={(v) => formatNumber(Math.round(v))}
          empty="İlk gün sonunda kaydedilir."
        />
      </div>
      <Section
        title="Tercih profilleri"
        note="Her yolculuk amacının yolcuları üç profile bölünür. Profil, bileti kendi zaman değeriyle dakikaya çevirir; beklemeyi, yürümeyi, aktarmayı, kalabalığı, türün konforunu ve güvenilirliğini kendi ağırlığıyla tartar. Toplu taşımada kendi en iyi güzergâhını, sonra ulaşım biçimini seçer: herkes en hızlı yolu seçmez."
      >
        <div className="chart-grid" data-testid="traveler-profiles">
          {st.profiles.map((p) => (
            <SegmentedBar
              key={p.profile.id}
              title={p.profile.name}
              parts={MODE_KEYS.map((m, i) => ({ name: MODE_NAMES[m], value: Math.round(p.modes[m]), color: SERIES[i] }))}
              unit="yolculuk"
              foot={`${formatNumber(Math.round(p.trips))} yolculuk (tek yön) · ${profileWeights(p.profile)}`}
            />
          ))}
        </div>
      </Section>
      <Section title="Amaca göre" note="Tek yön yolculuk. Yapılamayan: hedefi belli, ama yol, yürüme ya da hatla ulaşılamıyor.">
        {purposes.length === 0 ? (
          <p className="muted small">Henüz yolculuk yok.</p>
        ) : (
          <div className="table-wrap">
            <table className="data-table" data-testid="purpose-table">
                        <thead>
                          <tr>
                            <th scope="col">Amaç</th>
                            <th scope="col">Yolculuk</th>
                            <th scope="col">Toplu taşıma</th>
                            <th scope="col">Yapılamayan</th>
                          </tr>
                        </thead>
                        <tbody>
                          {purposes.map((p) => (
                            <tr key={p.purpose}>
                              <td>{PURPOSE_NAMES[p.purpose]}</td>
                              <td>{formatNumber(Math.round(p.trips))}</td>
                              <td>{p.trips > 0 ? pct(p.transit / p.trips) : "—"}</td>
                              <td className={p.unreachable > 0 ? "minus" : ""}>{formatNumber(Math.round(p.unreachable))}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
          </div>
        )}
      </Section>
      <p className="muted small">
        Ana tür: yolculukta en uzun süre binilen tür. Aktarma: aynı yolculukta hat değiştirmek; istasyonda peronlar arası yürüme ya da yakındaki
        başka bir durağa yürüme süresi yolculuğa eklenir.
      </p>
    </>
  );
}

// ───────────────────────── Aktarma merkezleri ─────────────────────────

function HubsView({ sim }: { sim: SimSnapshot }) {
  const game = session.game;
  const data = useMemo(() => {
    void sim.version;
    if (!game) return null;
    const a = game.sim.traffic.assignment();
    const transit = game.sim.transit;
    return {
      rows: hubRows(a.hubs, a.hubLoads),
      total: a.summary.transfers,
      stations: busiestStations(transit.stationDay, transit.stationCrowding),
      crowded: crowdedStationCount(transit.stationDay),
    };
  }, [game, sim.version]);
  if (!game || !data) return null;
  const { rows, stations, crowded } = data;
  const inHubs = rows.reduce((a, r) => a + r.transfers, 0);
  const air = rows.reduce((a, r) => a + r.air, 0);
  const withAirport = rows.some((r) => r.hub.terminals.length > 0);
  return (
    <>
      <div className="stat-tiles">
        <StatTile label="Aktarma merkezi" value={formatNumber(rows.length)} sub="en az iki tür ya da iki raylı/feribot hattı" />
        <StatTile label="Merkezlerde aktarma" value={formatFlow(inHubs)} sub={`bugün, gidiş + dönüş · bütün aktarmalar ${formatFlow(data.total)}`} />
        {withAirport && <StatTile label="Uçağa aktarma" value={formatFlow(air)} sub="toplu taşımayla havalimanına gelen ve giden" />}
        <StatTile
          label="Kapasitesini aşan istasyon"
          value={formatNumber(crowded)}
          sub="dün, en yoğun saatinde"
          tone={crowded > 0 ? "warn" : undefined}
        />
      </div>
      <Section
        title="Merkezler"
        note={`Merkez: yürüyerek aktarma yapılabilen (en çok ${formatMinutes(TRANSIT.transferWalkMinutes)}, yaya ağından) raylı, feribot ve otobüs durakları; yakındaki havalimanı terminali de katılır. Yan yana olmak yetmez, yaya yolu gerekir. Aktarma sayısı bugünkü yolculuklardan.`}
      >
        {rows.length === 0 ? (
          <p className="muted small">Henüz aktarma merkezi yok. Bir metro, tramvay, tren ya da feribot durağının yürüme mesafesine başka türden bir hat getir.</p>
        ) : (
          <div className="table-wrap">
            <table className="data-table" data-testid="hub-table">
              <thead>
                <tr>
                  <th scope="col">Merkez</th>
                  <th scope="col">Aktarma</th>
                  <th scope="col">En sık</th>
                  <th scope="col">
                    <span className="sr-only">Göster</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const top = r.pairs[0];
                  return (
                    <tr key={r.hub.id} data-testid={`hub-row-${r.hub.id}`}>
                      <td className="wrap">
                        <span className="nowrap">{placeName(game, r.hub.anchor)}</span>
                        <span className="hub-modes muted small">
                          {r.hub.modes.map((m) => (
                            <Icon key={m} name={MODE_ICON[m]} size={14} />
                          ))}
                          {r.hub.modes.map(modeLabel).join(", ").toLocaleLowerCase("tr")} · {r.hub.lines.length} hat
                        </span>
                      </td>
                      <td>{formatFlow(r.transfers + r.air)}</td>
                      <td className="wrap">
                        {top ? (
                          <>
                            <span className="nowrap">
                              {modeLabel(top.from)} → {modeLabel(top.to)}
                            </span>{" "}
                            <span className="nowrap">· {formatFlow(top.persons)}</span>
                          </>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td>
                        <ShowButton id={r.hub.anchor} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Section>
      <Section
        title="En yoğun istasyonlar"
        note="Dünkü biniş + iniş ve en yoğun saatin istasyon kapasitesine oranı. Kapasite aşılınca istasyonda binen yolcunun algıladığı süre uzar ve bazı yolcular başka yol ya da tür seçer; yakına ikinci bir istasyon yükü böler."
      >
        {stations.length === 0 ? (
          <p className="muted small">Henüz istasyon yükü yok: istasyonlu bir hat ilk gün sonunda hesaplanır.</p>
        ) : (
          <div className="table-wrap">
            <table className="data-table" data-testid="station-table">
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
                {stations.map((r) => {
                  const b = game.world.buildings.get(r.id);
                  return (
                    <tr key={r.id}>
                      <td className="wrap">
                        <span className="nowrap">{placeName(game, r.id)}</span>
                        {b && <span className="muted small"> · {getBuildingDef(b.defId).name.toLocaleLowerCase("tr")}</span>}
                      </td>
                      <td>{formatFlow(r.day.flow)}</td>
                      <td className={r.day.ratio > 1 ? "wrap minus" : "wrap"}>
                        <span className="nowrap">
                          {String(r.day.hour).padStart(2, "0")}.00 · {pct(r.day.ratio)}
                        </span>
                        {r.crowding > 0 && <span className="muted small nowrap"> · +{formatNumber(r.crowding, 1)} dk</span>}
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
    </>
  );
}
