import { useMemo, useState, type ReactNode } from "react";
import { getBuildingDef } from "../../game/catalog/buildings";
import { MODES } from "../../game/catalog/transport";
import { formatMoney, formatMoneyShort, formatNumber } from "../../game/economy/economy";
import { dateParts, formatDateShort, formatMonth, MONTH_SHORT } from "../../game/sim/calendar";
import { SERVICE_NAMES } from "../../game/sim/ServiceCoverageSystem";
import { LEVEL_NAMES, levelOf, MODE_KEYS, MODE_NAMES, PURPOSE_NAMES, PURPOSES } from "../../game/sim/TrafficSystem";
import {
  accountExpense,
  accountIncome,
  EDUCATION_NAMES,
  EXPENSE_KEYS,
  HOUSEHOLD_KIND_NAMES,
  HOUSEHOLD_KINDS,
  INCOME_KEYS,
  type DaySample,
} from "../../game/sim/state";
import { session } from "../../session/GameSession";
import { closeDialog, useUI, type SimSnapshot, type StatsTab } from "../../store/ui";
import { ColumnChart, LineChart, SegmentedBar, SERIES, StatTile, type Series } from "../common/charts";
import { Dialog } from "../common/Dialog";
import { Icon, type IconName } from "../common/icons";
import { AccountRows, FactorList, kw, m3, Meter, pct, Row, SERVICE_ICON, ServiceList, trendOf } from "./Panels";

const TABS: { id: StatsTab; label: string; icon: IconName }[] = [
  { id: "general", label: "Genel", icon: "chart" },
  { id: "economy", label: "Ekonomi", icon: "coins" },
  { id: "energy", label: "Enerji", icon: "bolt" },
  { id: "water", label: "Su", icon: "drop" },
  { id: "services", label: "Hizmetler", icon: "heart" },
  { id: "population", label: "Nüfus", icon: "people" },
  { id: "transport", label: "Ulaşım", icon: "car" },
];

type Range = 30 | 90 | 0;
const RANGES: { value: Range; label: string }[] = [
  { value: 30, label: "30 gün" },
  { value: 90, label: "90 gün" },
  { value: 0, label: "Tümü" },
];

const signed = (v: number) => `${v >= 0 ? "+" : "−"}${formatMoney(Math.abs(Math.round(v)))}`;

function useSamples(sim: SimSnapshot, range: Range): { labels: string[]; rows: readonly DaySample[] } {
  return useMemo(() => {
    const rows = range ? sim.samples.slice(-range) : sim.samples;
    return { labels: rows.map((r) => formatDateShort(r.t)), rows };
  }, [sim.samples, range]);
}

function Section({ title, children, note }: { title: string; children: ReactNode; note?: ReactNode }) {
  return (
    <section className="st-section">
      <h4>{title}</h4>
      {children}
      {note && <p className="muted small">{note}</p>}
    </section>
  );
}

/** Bir yapıyı haritada göster: pencere kapanır, yapı seçilir ve kamera ona gider. */
function ShowButton({ id }: { id: number }) {
  return (
    <button
      type="button"
      className="link-btn"
      onClick={() => {
        closeDialog("stats");
        session.selectBuilding(id);
        session.focusBuilding(id);
      }}
    >
      Göster
    </button>
  );
}

// ───────────────────────── Genel ─────────────────────────

/** Kasadaki değişim: seçili aralığın ilk günlük örneğinden bu yana (örnek yoksa söyler). */
function moneyChange(rows: readonly DaySample[], money: number, clock: number): string {
  const first = rows[0];
  if (!first) return "henüz günlük kayıt yok";
  const days = Math.max(1, Math.round((clock - first.t) / (24 * 60)));
  return `son ${formatNumber(days)} günde ${signed(money - first.money)}`;
}

function GeneralTab({ sim, range }: { sim: SimSnapshot; range: Range }) {
  const money = useUI((s) => s.money);
  const unlimited = useUI((s) => s.unlimited);
  const clock = useUI((s) => s.clock);
  const t = sim.totals;
  const { labels, rows } = useSamples(sim, range);
  const net = accountIncome(sim.estimate.projected) - accountExpense(sim.estimate.projected);
  const trend = trendOf(t.happiness, t.happinessTarget);
  return (
    <>
      <div className="stat-tiles">
        <StatTile label="Nüfus" value={formatNumber(t.population)} sub={`${formatNumber(t.capacity)} kişilik konut`} />
        <StatTile
          label="Mutluluk"
          value={t.happiness === null ? "—" : Math.round(t.happiness)}
          sub={t.happiness === null ? "henüz sakin yok" : trend.text}
          tone={t.happiness === null ? undefined : t.happiness < 35 ? "bad" : t.happiness < 55 ? "warn" : "good"}
        />
        <StatTile label="Kasa" value={unlimited ? "Sınırsız" : formatMoneyShort(money)} sub={unlimited ? "yaratıcı mod" : moneyChange(rows, money, clock)} tone={!unlimited && money < 0 ? "bad" : undefined} />
        <StatTile label="Bu ay net (tahmin)" value={signed(net)} tone={net < 0 ? "warn" : undefined} />
        <StatTile label="İşsizlik" value={t.workforce ? pct(t.unemploymentRate, 1) : "—"} sub={`${formatNumber(t.unemployed)} kişi`} tone={t.unemploymentRate > 0.1 ? "warn" : undefined} />
        <StatTile
          label="Elektrik / su"
          value={`${t.power.without} / ${t.water.without}`}
          sub="ihtiyacı karşılanmayan yapı"
          tone={t.power.without + t.water.without > 0 ? "warn" : undefined}
        />
      </div>
      <div className="chart-grid">
        <LineChart title="Nüfus" subtitle="gün sonu, kişi" labels={labels} series={[{ name: "Nüfus", color: SERIES[0], values: rows.map((r) => r.population) }]} format={formatNumber} />
        <LineChart
          title="Mutluluk"
          subtitle="0–100, şehir ortalaması"
          labels={labels}
          yMax={100}
          series={[{ name: "Mutluluk", color: SERIES[2], values: rows.map((r) => (r.happiness === null ? null : Math.round(r.happiness))) }]}
          format={(v) => String(Math.round(v))}
        />
        <LineChart
          title="Kasa"
          subtitle="gün başı, ₺"
          labels={labels}
          series={[{ name: "Kasa", color: SERIES[3], values: rows.map((r) => r.money) }]}
          format={(v) => formatMoney(Math.round(v))}
        />
      </div>
      <p className="muted small">Grafikler her oyun gününün başında kaydedilen gerçek değerlerdir; son {formatNumber(180)} gün saklanır.</p>
    </>
  );
}

// ───────────────────────── Ekonomi ─────────────────────────

function EconomyTab({ sim }: { sim: SimSnapshot }) {
  const reports = sim.reports.slice(-12);
  const labels = reports.map((r) => `${MONTH_SHORT[r.month]} ${String(r.year).slice(2)}`);
  const clock = useUI((s) => s.clock);
  const p = dateParts(clock);
  const income = accountIncome(sim.estimate.projected);
  const expense = accountExpense(sim.estimate.projected);
  const series: Series[] = [
    { name: "Gelir", color: SERIES[0], values: reports.map((r) => r.income) },
    { name: "Gider", color: SERIES[1], values: reports.map((r) => r.expense) },
  ];
  return (
    <>
      <div className="chart-grid two">
        <ColumnChart
          title="Aylık gelir ve gider"
          subtitle="kapanmış aylar, ₺"
          labels={labels}
          series={series}
          format={(v) => formatMoney(Math.round(v))}
          empty="İlk ay kapandığında burada aylık gelir ve gider görünecek."
        />
        <Section title={`${formatMonth(p.year, p.month)} · ay sonu tahmini`} note="Tahmin, ayın şimdiye kadarki birikimine şu anki saatlik oranlarla ayın kalanının eklenmesiyle hesaplanır.">
          <AccountRows account={sim.estimate.projected} keys={INCOME_KEYS} />
          <AccountRows account={sim.estimate.projected} keys={EXPENSE_KEYS} />
          <Row label={<strong>Net</strong>} value={<strong>{signed(income - expense)}</strong>} tone={income - expense >= 0 ? "plus" : "minus"} />
          <Row label="Konut / ticari vergi oranı" value={`${pct(sim.taxes.residential)} / ${pct(sim.taxes.commercial)}`} />
        </Section>
      </div>
      {reports.length > 0 && (
        <Section title="Ay sonu raporları">
          <div className="table-wrap">
            <table className="data-table" data-testid="reports-table">
              <thead>
                <tr>
                  <th>Ay</th>
                  <th>Gelir</th>
                  <th>Gider</th>
                  <th>Net</th>
                  <th>Nüfus</th>
                  <th>Mutluluk</th>
                  <th>Kasa</th>
                </tr>
              </thead>
              <tbody>
                {[...reports].reverse().map((r) => (
                  <tr key={`${r.year}-${r.month}`}>
                    <td>{formatMonth(r.year, r.month)}</td>
                    <td className="plus">{formatMoney(r.income)}</td>
                    <td className="minus">{formatMoney(r.expense)}</td>
                    <td className={r.net >= 0 ? "plus" : "minus"}>{signed(r.net)}</td>
                    <td>{formatNumber(r.population)}</td>
                    <td>{r.happiness === null ? "—" : Math.round(r.happiness)}</td>
                    <td>{formatMoney(r.money)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      )}
      {reports.length > 0 && (
        <Section title={`Son rapor ayrıntısı: ${formatMonth(reports[reports.length - 1].year, reports[reports.length - 1].month)}`}>
          <AccountRows account={reports[reports.length - 1].account} keys={INCOME_KEYS} />
          <AccountRows account={reports[reports.length - 1].account} keys={EXPENSE_KEYS} />
        </Section>
      )}
    </>
  );
}

// ───────────────────────── Enerji / Su ─────────────────────────

interface FacilityRow {
  id: number;
  name: string;
  output: number;
  capacity: number;
  stored?: number;
  storage?: number;
  status: string;
  ok: boolean;
}

/** Üretici/depo yapılarının o anki durumu (oyunun kendi simülasyon kayıtlarından). */
function useFacilities(kind: "power" | "water", version: number): FacilityRow[] {
  return useMemo(() => {
    const sim = session.game?.sim;
    if (!sim) return [];
    const out: FacilityRow[] = [];
    for (const b of sim.city.index().all) {
      const p = sim.city.profileOf(b);
      const s = sim.city.sim(b.id);
      const name = getBuildingDef(b.defId).name;
      const needs = [p.operationalRequirements.power && !s.powered ? "elektrik yok" : "", p.operationalRequirements.water && !s.watered ? "su yok" : ""].filter(Boolean);
      if (kind === "power" && p.electricityProduction > 0) {
        out.push({ id: b.id, name, output: s.output, capacity: p.electricityProduction, status: s.producing ? "Çalışıyor" : `Durdu: ${needs.join(", ") || "girdi yetmiyor"}`, ok: s.producing });
      } else if (kind === "water" && (p.waterProduction > 0 || p.waterStorage > 0)) {
        out.push({
          id: b.id,
          name,
          output: s.output,
          capacity: p.waterProduction,
          stored: p.waterStorage > 0 ? s.stored : undefined,
          storage: p.waterStorage > 0 ? p.waterStorage : undefined,
          status: s.producing ? "Çalışıyor" : `Durdu: ${needs.join(", ") || "girdi yetmiyor"}`,
          ok: s.producing,
        });
      }
    }
    return out;
    // `version` simülasyon her güncellendiğinde değişir; listeyi o zaman yeniden kurarız.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, version]);
}

function FacilityTable({ rows, unit, empty }: { rows: FacilityRow[]; unit: (v: number) => string; empty: string }) {
  if (!rows.length) return <p className="muted small">{empty}</p>;
  return (
    <div className="table-wrap">
      <table className="data-table">
        <thead>
          <tr>
            <th>Yapı</th>
            <th>Üretim</th>
            <th>Kullanım</th>
            <th>Durum</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>{r.name}</td>
              <td>
                {r.capacity > 0 ? `${unit(r.output)} / ${unit(r.capacity)}` : r.storage ? `${formatNumber(Math.round(r.stored ?? 0))} / ${formatNumber(r.storage)} m³` : "—"}
              </td>
              <td className="meter-cell">{r.capacity > 0 ? <Meter value={r.output / r.capacity} tone="info" /> : r.storage ? <Meter value={(r.stored ?? 0) / r.storage} tone="info" /> : null}</td>
              <td className={r.ok ? "" : "minus"}>{r.status}</td>
              <td>
                <ShowButton id={r.id} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function EnergyTab({ sim, range }: { sim: SimSnapshot; range: Range }) {
  const { labels, rows } = useSamples(sim, range);
  const facilities = useFacilities("power", sim.version);
  const pw = sim.totals.power;
  return (
    <>
      <div className="stat-tiles">
        <StatTile label="Üretim kapasitesi" value={kw(pw.capacity)} sub={`${pw.producers} santral`} />
        <StatTile label="Karşılanan tüketim" value={kw(pw.use)} sub={pw.capacity ? `kapasite kullanımı ${pct(pw.use / pw.capacity)}` : "üretim yok"} />
        <StatTile label="Toplam talep" value={kw(pw.demand)} sub={`${pw.consumers} tüketici yapı`} />
        <StatTile label="Elektriksiz yapı" value={formatNumber(pw.without)} sub={`${pw.unconnected} bağlı değil · ${pw.unserved} üretim yetmiyor`} tone={pw.without ? "warn" : "good"} />
      </div>
      <div className="chart-grid">
        <LineChart
          title="Elektrik"
          subtitle="gün başı, kW"
          labels={labels}
          series={[
            { name: "Kapasite", color: SERIES[0], values: rows.map((r) => r.powerCapacity) },
            { name: "Tüketim", color: SERIES[1], values: rows.map((r) => r.powerUse) },
            { name: "Talep", color: SERIES[2], values: rows.map((r) => r.powerDemand) },
          ]}
          format={kw}
        />
      </div>
      <Section
        title="Santraller"
        note="Üretim yetmediğinde önce eğlence ve ulaşım, sonra ticaret, konut, kamu ve acil hizmetler kesilir; aynı sınıfta en son kurulan önce kesilir."
      >
        <FacilityTable rows={facilities} unit={kw} empty="Henüz santral yok. Enerji kategorisinden bir santral kur ve hatla konutlara bağla." />
      </Section>
    </>
  );
}

function WaterTab({ sim, range }: { sim: SimSnapshot; range: Range }) {
  const { labels, rows } = useSamples(sim, range);
  const facilities = useFacilities("water", sim.version);
  const w = sim.totals.water;
  return (
    <>
      <div className="stat-tiles">
        <StatTile label="Üretim kapasitesi" value={m3(w.capacity)} sub={`${w.producers} tesis`} />
        <StatTile label="Karşılanan tüketim" value={m3(w.use)} sub={w.capacity ? `kapasite kullanımı ${pct(w.use / w.capacity)}` : "üretim yok"} />
        <StatTile label="Depodaki su" value={w.storageCapacity ? `${formatNumber(Math.round(w.stored))} m³` : "—"} sub={w.storageCapacity ? `${formatNumber(w.storageCapacity)} m³ depo` : "su kulesi yok"} />
        <StatTile label="Susuz yapı" value={formatNumber(w.without)} sub={`${w.unconnected} bağlı değil · ${w.unserved} su yetmiyor`} tone={w.without ? "warn" : "good"} />
      </div>
      <div className="chart-grid two">
        <LineChart
          title="Su"
          subtitle="gün başı, m³/gün"
          labels={labels}
          series={[
            { name: "Kapasite", color: SERIES[0], values: rows.map((r) => r.waterCapacity) },
            { name: "Tüketim", color: SERIES[1], values: rows.map((r) => r.waterUse) },
            { name: "Talep", color: SERIES[2], values: rows.map((r) => r.waterDemand) },
          ]}
          format={m3}
        />
        <LineChart
          title="Depodaki su"
          subtitle="gün başı, m³"
          labels={labels}
          series={[{ name: "Depo", color: SERIES[0], values: rows.map((r) => r.stored) }]}
          format={(v) => `${formatNumber(Math.round(v))} m³`}
          empty={w.storageCapacity ? undefined : "Su kulesi kurulunca depodaki su burada izlenir."}
        />
      </div>
      <Section title="Su tesisleri" note="Pompa ve arıtma tesisi elektrik ister. Su kulesi fazla suyu depolar, üretim yetmediğinde depodan verir.">
        <FacilityTable rows={facilities} unit={m3} empty="Henüz su tesisi yok. Enerji kategorisinden bir su pompası kur ve boruyla konutlara bağla." />
      </Section>
    </>
  );
}

// ───────────────────────── Hizmetler ─────────────────────────

function ServicesTab({ sim }: { sim: SimSnapshot }) {
  const rows = useMemo(() => {
    const s = session.game?.sim;
    if (!s) return [];
    return s.city
      .index()
      .services.map((b) => {
        const p = s.city.profileOf(b);
        const st = s.city.sim(b.id);
        return {
          id: b.id,
          name: getBuildingDef(b.defId).name,
          type: p.serviceType!,
          radius: p.serviceRadius,
          load: st.serviceLoad,
          capacity: st.serviceCapacity,
          maxCapacity: p.serviceCapacity,
          staff: st.employees,
          jobs: p.jobsCapacity,
          active: st.active,
        };
      })
      .sort((a, b) => a.type.localeCompare(b.type) || a.id - b.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sim.version]);
  return (
    <>
      <Section title="Kapsam" note="Kapsam: ihtiyaç sahibi nüfusun, kapasitesi yeten bir hizmet yapısına yol ağı üzerinden süre sınırı içinde ulaşabilen kısmı. Süre serbest akış hızıyla ölçülür; yola bağlı olmayan konut kapsam dışında kalır.">
        <ServiceList />
      </Section>
      <Section title="Hizmet yapıları" note="Etkin kapasite çalışan sayısıyla orantılıdır: personeli eksik yapı daha az kişiye hizmet verir.">
        {rows.length === 0 ? (
          <p className="muted small">Henüz hizmet yapısı yok. Kamu kategorisinden sağlık, eğitim ve güvenlik yapıları kurabilirsin.</p>
        ) : (
          <div className="table-wrap">
            <table className="data-table" data-testid="service-buildings">
              <thead>
                <tr>
                  <th>Yapı</th>
                  <th>Hizmet</th>
                  <th>Yük / etkin kapasite</th>
                  <th>Personel</th>
                  <th>Alan</th>
                  <th>Durum</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td>{r.name}</td>
                    <td>
                      <span className="svc-name">
                        <Icon name={SERVICE_ICON[r.type]} size={14} />
                        {SERVICE_NAMES[r.type]}
                      </span>
                    </td>
                    <td className={r.capacity > 0 && r.load > r.capacity ? "minus" : ""}>
                      {formatNumber(Math.round(r.load))} / {formatNumber(Math.round(r.capacity))}
                      <span className="muted small"> (en çok {formatNumber(r.maxCapacity)})</span>
                    </td>
                    <td>
                      {formatNumber(r.staff)} / {formatNumber(r.jobs)}
                    </td>
                    <td>{r.radius} kare</td>
                    <td className={r.active ? "" : "minus"}>{r.active ? "Çalışıyor" : "Kapalı (elektrik/su yok)"}</td>
                    <td>
                      <ShowButton id={r.id} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
    </>
  );
}

// ───────────────────────── Nüfus ─────────────────────────

function PopulationTab({ sim, range }: { sim: SimSnapshot; range: Range }) {
  const { labels, rows } = useSamples(sim, range);
  const t = sim.totals;
  const flow = rows.slice(-30);
  return (
    <>
      <div className="stat-tiles">
        <StatTile label="Nüfus" value={formatNumber(t.population)} sub={`${formatNumber(t.households)} hane`} />
        <StatTile label="Doluluk" value={t.capacity ? pct(t.occupancy) : "—"} sub={`${formatNumber(t.vacant)} kişilik boş yer`} />
        <StatTile label="Çalışan" value={formatNumber(t.employed)} sub={`${formatNumber(t.workforce)} çalışabilir kişi`} />
        <StatTile label="Boş iş" value={formatNumber(t.openJobs)} sub={`${formatNumber(t.jobs)} iş yeri kapasitesi`} />
        <StatTile label="Son 30 gün" value={`${t.arrivals30 > 0 ? "+" : ""}${formatNumber(t.arrivals30)} / ${t.departures30 > 0 ? "−" : ""}${formatNumber(t.departures30)}`} sub="gelen / giden" />
        <StatTile label="Göç çekiciliği" value={pct(t.attraction)} sub="mutluluk, iş ve vergiden" />
      </div>
      <div className="chart-grid two">
        <LineChart
          title="Nüfus ve konut kapasitesi"
          subtitle="gün başı, kişi"
          labels={labels}
          series={[
            { name: "Nüfus", color: SERIES[0], values: rows.map((r) => r.population) },
            { name: "Kapasite", color: SERIES[1], values: rows.map((r) => r.capacity) },
          ]}
          format={formatNumber}
        />
        <ColumnChart
          title="Gelen ve giden"
          subtitle="son 30 gün, kişi/gün"
          labels={flow.map((r) => formatDateShort(r.t))}
          series={[
            { name: "Gelen", color: SERIES[2], values: flow.map((r) => r.arrivals) },
            { name: "Giden", color: SERIES[1], values: flow.map((r) => r.departures) },
          ]}
          format={formatNumber}
          empty="İlk gün bitince taşınmalar burada görünecek."
        />
        <LineChart
          title="İstihdam"
          subtitle="gün başı, kişi"
          labels={labels}
          series={[
            { name: "Çalışabilir", color: SERIES[0], values: rows.map((r) => r.workforce) },
            { name: "Çalışan", color: SERIES[2], values: rows.map((r) => r.employed) },
            { name: "İş yeri", color: SERIES[3], values: rows.map((r) => r.jobs) },
          ]}
          format={formatNumber}
        />
      </div>
      <div className="chart-grid">
        <SegmentedBar title="Hane türüne göre nüfus" unit="kişi" parts={HOUSEHOLD_KINDS.map((k) => ({ name: HOUSEHOLD_KIND_NAMES[k], value: t.kinds[k] }))} />
        <SegmentedBar title="Eğitim düzeyi (çocuklar ve liseliler hariç)" unit="kişi" parts={([0, 1, 2] as const).map((e) => ({ name: EDUCATION_NAMES[e], value: t.education[e] }))} />
        <SegmentedBar
          title="Yaş grupları"
          unit="kişi"
          parts={[
            { name: "Çocuk", value: t.ageGroups.kids },
            { name: "Genç", value: t.ageGroups.teens },
            { name: "Üniversiteli", value: t.ageGroups.students },
            { name: "Yetişkin", value: t.ageGroups.adults },
            { name: "Emekli", value: t.ageGroups.seniors },
          ]}
        />
      </div>
      <Section title="Mutluluk etkenleri" note="Her hane bu etkenlerin ağırlıklı ortalamasına doğru saatte biraz yaklaşır; uzun süre mutsuz kalan haneler şehirden ayrılır.">
        {t.happiness === null ? <p className="muted small">Şehirde henüz kimse yaşamıyor.</p> : <FactorList factors={t.factors} />}
      </Section>
    </>
  );
}

/** Şehir istatistikleri: gerçek simülasyon geçmişinden grafikler ve tablolar. */
// ───────────────────────── Ulaşım ─────────────────────────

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

function TransportTab({ sim, range }: { sim: SimSnapshot; range: Range }) {
  const clock = useUI((s) => s.clock);
  const hour = Math.floor(clock / 60) % 24;
  const game = session.game;
  const traffic = game?.sim.traffic;
  // Geçmiş: gün sonlarında kaydedilen günlük özetler (kayda yazılır; sahte veri yok).
  const history = useMemo(() => {
    void sim.version;
    const all = traffic?.history ?? [];
    return range ? all.slice(-range) : all.slice();
  }, [traffic, sim.version, range]);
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
          parts={MODE_KEYS.map((m) => ({ name: MODE_NAMES[m], value: Math.round(o.byMode[m]) }))}
          unit="yolculuk"
        />
        <SegmentedBar title="Bugün amaca göre yolculuk (tek yön)" parts={PURPOSES.map((p, i) => ({ name: PURPOSE_NAMES[p], value: Math.round(s.byPurpose[i]) }))} unit="yolculuk" />
        <LineChart
          title="Yolculuk"
          subtitle="gün sonu, kişi yolculuğu"
          labels={labels}
          series={[
            { name: "Otomobil", color: SERIES[0], values: history.map((d) => d.car) },
            { name: "Toplu taşıma", color: SERIES[1], values: history.map((d) => d.transit) },
            { name: "Yürüme", color: SERIES[2], values: history.map((d) => d.walk) },
            { name: "Taksi", color: SERIES[3], values: history.map((d) => d.taxi) },
          ]}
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
        <ColumnChart
          title="Toplu taşıma yolcusu"
          subtitle="gün sonu, taşınan yolcu"
          labels={labels}
          series={[
            { name: "Otobüs", color: SERIES[0], values: history.map((d) => Math.round(d.busRiders)) },
            { name: "Feribot", color: SERIES[2], values: history.map((d) => Math.round(d.ferryRiders)) },
          ]}
          format={(v) => formatNumber(Math.round(v))}
          empty="İlk gün sonunda kaydedilir."
        />
      </div>
      <Section title="En yoğun yollar" note="Günlük araç, iki yönün toplamı. En yoğun saat: o kesimin en dolu saatindeki akım/kapasite oranı.">
        {view.busiest.length === 0 ? (
          <p className="muted small">Henüz yolda araç yok.</p>
        ) : (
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
        )}
      </Section>
      <Section title="Hatlar" note="Dünkü değerler: binen ve taşınan yolcu, bilet geliri ve işletme gideri gün sonunda hesaplanır.">
        {view.plans.length === 0 ? (
          <p className="muted small">Henüz hat yok.</p>
        ) : (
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

export function StatsDialog() {
  const sim = useUI((s) => s.sim);
  const tab = useUI((s) => s.statsTab);
  const [range, setRange] = useState<Range>(90);
  const showsRange = tab === "general" || tab === "energy" || tab === "water" || tab === "population" || tab === "transport";
  return (
    <Dialog id="stats" title="Şehir istatistikleri" eyebrow="City statistics" wide>
      <div className="st-toolbar">
        <div className="tabs" role="tablist" aria-label="İstatistik bölümleri">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              className={`tab${tab === t.id ? " on" : ""}`}
              onClick={() => useUI.setState({ statsTab: t.id })}
              data-testid={`stats-tab-${t.id}`}
            >
              <Icon name={t.icon} size={16} />
              {t.label}
            </button>
          ))}
        </div>
        {showsRange && (
          <div className="chips choose range" role="group" aria-label="Zaman aralığı">
            {RANGES.map((r) => (
              <button key={r.value} type="button" className={`chip${range === r.value ? " on" : ""}`} aria-pressed={range === r.value} onClick={() => setRange(r.value)}>
                {r.label}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="st-body" role="tabpanel" data-testid={`stats-panel-${tab}`}>
        {!sim ? (
          <p className="muted">Şehir verisi yükleniyor…</p>
        ) : tab === "general" ? (
          <GeneralTab sim={sim} range={range} />
        ) : tab === "economy" ? (
          <EconomyTab sim={sim} />
        ) : tab === "energy" ? (
          <EnergyTab sim={sim} range={range} />
        ) : tab === "water" ? (
          <WaterTab sim={sim} range={range} />
        ) : tab === "services" ? (
          <ServicesTab sim={sim} />
        ) : tab === "transport" ? (
          <TransportTab sim={sim} range={range} />
        ) : (
          <PopulationTab sim={sim} range={range} />
        )}
      </div>
    </Dialog>
  );
}
