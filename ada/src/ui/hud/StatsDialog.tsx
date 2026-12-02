import { useMemo, useState, type ReactNode } from "react";
import { getBuildingDef } from "../../game/catalog/buildings";
import { formatMoney, formatMoneyShort, formatNumber } from "../../game/economy/economy";
import { dateParts, formatDateShort, formatMonth, MONTH_SHORT } from "../../game/sim/calendar";
import { SERVICE_NAMES } from "../../game/sim/ServiceCoverageSystem";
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
      <Section title="Kapsam" note="Kapsam: ihtiyaç sahibi nüfusun, hizmet alanı içinde ve kapasitesi yeten bir yapıya erişebilen kısmı. Uzaklık kuş uçuşu kare olarak ölçülür; yolculuk süresi değildir.">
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
export function StatsDialog() {
  const sim = useUI((s) => s.sim);
  const tab = useUI((s) => s.statsTab);
  const [range, setRange] = useState<Range>(90);
  const showsRange = tab === "general" || tab === "energy" || tab === "water" || tab === "population";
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
        ) : (
          <PopulationTab sim={sim} range={range} />
        )}
      </div>
    </Dialog>
  );
}
