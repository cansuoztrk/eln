import type { ReactNode } from "react";
import type { ServiceType } from "../../game/catalog/buildings";
import { formatMoney, formatNumber } from "../../game/economy/economy";
import { ECONOMY, HAPPINESS, POPULATION } from "../../game/sim/balance";
import { dateParts, formatDateShort, formatMonth, formatTime } from "../../game/sim/calendar";
import { FACTOR_ADVICE, FACTOR_NAMES } from "../../game/sim/HappinessSystem";
import { SERVICE_AUDIENCE, SERVICE_NAMES } from "../../game/sim/ServiceCoverageSystem";
import { ACCOUNT_LABELS, accountExpense, accountIncome, EXPENSE_KEYS, INCOME_KEYS, type FactorSummary, type MonthAccount } from "../../game/sim/state";
import { session } from "../../session/GameSession";
import { useUI } from "../../store/ui";
import { Icon, type IconName } from "../common/icons";
import { formatAgo } from "../format";
import { withSuffix } from "../../game/core/turkish";

/** Son işlemler: inşaat harcamaları ve ay sonu kalemleri (oyun tarihiyle). */
export function LedgerList() {
  const ledger = useUI((s) => s.ledger);
  const unlimited = useUI((s) => s.unlimited);
  return (
    <>
      {unlimited && <p className="muted small">Yaratıcı mod: tutarlar kaydedilir ama bütçeden düşülmez.</p>}
      {ledger.length === 0 ? (
        <p className="muted small">Henüz işlem yok.</p>
      ) : (
        <ul className="ledger-list" data-testid="ledger">
          {ledger.map((t) => (
            <li key={t.id}>
              <span className="ledger-label">{t.label}</span>
              <span className={t.amount < 0 ? "minus" : "plus"}>{t.amount < 0 ? `−${formatMoney(-t.amount)}` : `+${formatMoney(t.amount)}`}</span>
              <span className="muted small">{t.gameTime !== undefined ? `${formatDateShort(t.gameTime)} ${formatTime(t.gameTime)} · ${formatAgo(t.at)}` : formatAgo(t.at)}</span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export const pct = (v: number, digits = 0) => `%${formatNumber(v * 100, digits)}`;
export const kw = (v: number) => `${formatNumber(Math.round(v))} kW`;
export const m3 = (v: number) => `${formatNumber(Math.round(v))} m³/gün`;

export function Row({ label, value, tone, hint, testId }: { label: ReactNode; value: ReactNode; tone?: "plus" | "minus" | "warn" | "muted"; hint?: string; testId?: string }) {
  return (
    <div className="kv" title={hint}>
      <span className="kv-label">{label}</span>
      <span className={`kv-value${tone ? ` ${tone}` : ""}`} data-testid={testId}>
        {value}
      </span>
    </div>
  );
}

/** 0–1 arası bir değerin yatay çubuğu. */
export function Meter({ value, tone }: { value: number; tone?: "good" | "warn" | "bad" | "info" }) {
  const v = Math.max(0, Math.min(1, value));
  const t = tone ?? (v >= 0.67 ? "good" : v >= 0.34 ? "warn" : "bad");
  return (
    <span className={`meter ${t}`} aria-hidden="true">
      <span style={{ width: `${v * 100}%` }} />
    </span>
  );
}

function Head({ icon, title, eyebrow, children }: { icon: IconName; title: string; eyebrow: string; children?: ReactNode }) {
  return (
    <div className="pp-head">
      <span className="pp-icon">
        <Icon name={icon} />
      </span>
      <div>
        <span className="eyebrow" lang="en">
          {eyebrow}
        </span>
        <h3>{title}</h3>
      </div>
      {children}
      <button type="button" className="icon-btn small" aria-label="Kapat" onClick={() => useUI.setState({ panel: null })}>
        <Icon name="close" size={16} />
      </button>
    </div>
  );
}

function TaxSlider({ label, value, onChange, note, testId }: { label: string; value: number; onChange: (v: number) => void; note: string; testId: string }) {
  return (
    <label className="tax">
      <span className="tax-top">
        <span>{label}</span>
        <strong data-testid={`${testId}-value`}>{pct(value)}</strong>
      </span>
      <input
        type="range"
        min={ECONOMY.taxMin * 100}
        max={ECONOMY.taxMax * 100}
        step={ECONOMY.taxStep * 100}
        value={Math.round(value * 100)}
        onChange={(e) => onChange(Number(e.target.value) / 100)}
        data-testid={testId}
        aria-valuetext={pct(value)}
      />
      <small className="muted">{note}</small>
    </label>
  );
}

export function AccountRows({ account, keys }: { account: MonthAccount; keys: readonly (keyof MonthAccount)[] }) {
  return (
    <>
      {keys.map((k) =>
        account[k] ? <Row key={k} label={ACCOUNT_LABELS[k]} value={formatMoney(Math.round(account[k]))} tone={INCOME_KEYS.includes(k as never) ? "plus" : "minus"} /> : null,
      )}
    </>
  );
}

export function EconomyPanel() {
  const sim = useUI((s) => s.sim);
  const money = useUI((s) => s.money);
  const unlimited = useUI((s) => s.unlimited);
  const clock = useUI((s) => s.clock);
  if (!sim) return null;
  const { estimate, taxes, reports } = sim;
  const p = dateParts(clock);
  const income = accountIncome(estimate.projected);
  const expense = accountExpense(estimate.projected);
  const net = income - expense;
  const last = reports[reports.length - 1];
  const monthly = accountExpense(estimate.rates);
  const low = !unlimited && monthly > 0 && money < monthly * ECONOMY.lowBudgetMonths;
  return (
    <div className="pp" data-testid="economy-panel">
      <Head icon="coins" title="Bütçe" eyebrow="Budget" />
      {!unlimited && money < 0 && <p className="notice warn">Kasa ekside. Yeni yapı kurulamaz; mevcut yapılar çalışmaya devam eder.</p>}
      {!unlimited && money >= 0 && low && <p className="notice warn">Kasadaki para iki aylık giderden az.</p>}
      <section>
        <h4>Vergiler</h4>
        <TaxSlider
          label="Konut vergisi"
          value={taxes.residential}
          onChange={(v) => session.setTaxes({ residential: v })}
          note={`Sakinlerin gelirinden alınır. %${withSuffix(Math.round(HAPPINESS.taxComfort * 100), "genitive")} üstü mutluluğu, yüksek oran göçü düşürür.`}
          testId="tax-residential"
        />
        <TaxSlider
          label="Ticari vergi"
          value={taxes.commercial}
          onChange={(v) => session.setTaxes({ commercial: v })}
          note={`İş yerlerinin cirosundan alınır. %${withSuffix(Math.round(HAPPINESS.commercialTaxComfort * 100), "genitive")} üstü fiyatları artırır, ekonomi memnuniyeti düşer.`}
          testId="tax-commercial"
        />
      </section>
      <section>
        <h4>
          {formatMonth(p.year, p.month)} · ay sonu tahmini
        </h4>
        <AccountRows account={estimate.projected} keys={INCOME_KEYS} />
        <AccountRows account={estimate.projected} keys={EXPENSE_KEYS} />
        <Row label={<strong>Net</strong>} value={<strong>{`${net >= 0 ? "+" : "−"}${formatMoney(Math.abs(Math.round(net)))}`}</strong>} tone={net >= 0 ? "plus" : "minus"} />
        <small className="muted">
          Şimdiye kadar birikti: gelir {formatMoney(Math.round(accountIncome(estimate.soFar)))}, gider {formatMoney(Math.round(accountExpense(estimate.soFar)))}. Tutarlar ay sonunda kasaya işlenir.
        </small>
      </section>
      {last && (
        <section>
          <h4 data-testid="last-month">Geçen ay: {formatMonth(last.year, last.month)}</h4>
          <Row label="Gelir" value={formatMoney(last.income)} tone="plus" testId="last-income" />
          <Row label="Gider" value={formatMoney(last.expense)} tone="minus" testId="last-expense" />
          <Row label="Net" value={`${last.net >= 0 ? "+" : "−"}${formatMoney(Math.abs(last.net))}`} tone={last.net >= 0 ? "plus" : "minus"} testId="last-net" />
        </section>
      )}
      <section>
        <h4>Son işlemler</h4>
        <LedgerList />
      </section>
      <div className="pp-actions">
        <button type="button" className="btn" onClick={() => session.openStats("economy")}>
          <Icon name="chart" size={18} /> Ekonomi raporu
        </button>
      </div>
    </div>
  );
}

export function trendOf(now: number | null, target: number | null): { icon: IconName | null; text: string } {
  if (now === null || target === null) return { icon: null, text: "" };
  const d = target - now;
  if (d > 1) return { icon: "arrowUp", text: `yükseliyor (${withSuffix(Math.round(target), "dative")} doğru)` };
  if (d < -1) return { icon: "arrowDown", text: `düşüyor (${withSuffix(Math.round(target), "dative")} doğru)` };
  return { icon: null, text: "dengede" };
}

/** Mutluluk etkenleri: en zayıftan başlayarak, 60'ın altındakiler için öneriyle. */
export function FactorList({ factors }: { factors: readonly FactorSummary[] }) {
  const sorted = [...factors].sort((a, b) => a.value - b.value);
  return (
    <ul className="factors" data-testid="factors">
      {sorted.map((f) => (
        <li key={f.factor} title={f.value < 60 ? FACTOR_ADVICE[f.factor] : undefined}>
          <span className="f-name">{FACTOR_NAMES[f.factor]}</span>
          <Meter value={f.value / 100} />
          <span className="f-val">{Math.round(f.value)}</span>
          {f.value < 60 && <small className="f-advice">{FACTOR_ADVICE[f.factor]}</small>}
        </li>
      ))}
    </ul>
  );
}

export function CityPanel() {
  const sim = useUI((s) => s.sim);
  if (!sim) return null;
  const t = sim.totals;
  const trend = trendOf(t.happiness, t.happinessTarget);
  return (
    <div className="pp" data-testid="city-panel">
      <Head icon="people" title="Şehir" eyebrow="City" />
      <section>
        <h4>Nüfus</h4>
        <Row label="Nüfus / konut kapasitesi" value={`${formatNumber(t.population)} / ${formatNumber(t.capacity)}`} testId="city-population" />
        <Row label="Doluluk" value={t.capacity ? pct(t.occupancy) : "—"} />
        <Row label="Hane" value={formatNumber(t.households)} />
        <Row label="Boş konut kapasitesi" value={`${formatNumber(t.vacant)} kişi`} />
        <Row label="Bugün gelen / giden" value={`${formatNumber(t.arrivalsToday)} / ${formatNumber(t.departuresToday)}`} />
        <Row label="Son 30 günde gelen / giden" value={`${formatNumber(t.arrivals30)} / ${formatNumber(t.departures30)}`} />
        <Row label="Göç çekiciliği" value={pct(t.attraction)} hint="Mutluluk, boş iş ve konut vergisinden hesaplanır. Yalnızca elektriği ve suyu olan boş konutlara taşınılır." />
        {t.capacity > 0 && t.population === 0 && <p className="muted small">Konutlara elektrik ve su gidince insanlar yavaş yavaş taşınır.</p>}
      </section>
      <section>
        <h4>İstihdam</h4>
        <Row label="Çalışabilir nüfus" value={formatNumber(t.workforce)} testId="city-workforce" />
        <Row label="Çalışan" value={formatNumber(t.employed)} testId="city-employed" />
        <Row label="İşsiz" value={t.workforce ? `${formatNumber(t.unemployed)} (${pct(t.unemploymentRate, 1)})` : "—"} tone={t.unemploymentRate > 0.1 ? "warn" : undefined} />
        {t.unreachable > 0 && (
          <Row
            label="İşe ulaşamayan"
            value={formatNumber(t.unreachable)}
            tone="warn"
            testId="city-unreachable"
            hint="İşsizlerden, evinden yolla ya da hatla çalışan hiçbir iş yerine ulaşamayanlar: konutun yolu yok ya da bağlı olduğu yol ağında çalışan bir iş yeri yok ve hiçbir hat da bir iş yerine götürmüyor. Yol bağlantıları katmanına bak."
          />
        )}
        <Row label="İş yeri kapasitesi" value={formatNumber(t.jobs)} />
        <Row label="Boş iş (çalışan yapılarda)" value={formatNumber(t.openJobs)} />
        {t.understaffed > 0 && <Row label="Personeli eksik yapı" value={formatNumber(t.understaffed)} tone="warn" />}
      </section>
      <section>
        <h4 className="h-with">
          Mutluluk
          <span className="big-num" data-testid="city-happiness">
            {t.happiness === null ? "—" : Math.round(t.happiness)}
          </span>
          {trend.icon && <Icon name={trend.icon} size={16} />}
          <small className="muted">{trend.text}</small>
        </h4>
        {t.happiness === null ? (
          <p className="muted small">Şehirde henüz kimse yaşamıyor; mutluluk ilk sakinlerle hesaplanır.</p>
        ) : (
          <>
            <p className="muted small">
              Hanelerin mutluluğu aşağıdaki etkenlerin ağırlıklı ortalamasıdır ve her saat hedefe doğru yavaşça değişir. Elektriği ya da suyu olmayan hane {withSuffix(HAPPINESS.basicNeedsCap, "accusative")} geçemez;{" "}
              {withSuffix(POPULATION.departureHappiness, "genitive")} altında kalan haneler zamanla şehirden ayrılır.
            </p>
            <FactorList factors={t.factors} />
          </>
        )}
      </section>
      <div className="pp-actions">
        <button type="button" className="btn" onClick={() => session.openStats("population")}>
          <Icon name="chart" size={18} /> Nüfus istatistikleri
        </button>
        <button type="button" className="btn" onClick={() => session.setLayer("happiness")}>
          <Icon name="layers" size={18} /> Mutluluk katmanı
        </button>
      </div>
    </div>
  );
}

export const SERVICE_ICON: Record<ServiceType, IconName> = {
  health: "heart",
  primary: "school",
  secondary: "school",
  university: "school",
  police: "shield",
  fire: "flame",
  social: "smile",
  waste: "trash",
};

export function ServiceList({ compact = false }: { compact?: boolean }) {
  const sim = useUI((s) => s.sim);
  if (!sim) return null;
  return (
    <ul className="services" data-testid="services">
      {sim.totals.services.map((s) => {
        const coverage = s.needed > 0 ? s.covered / s.needed : 0;
        const over = s.capacity > 0 && s.load > s.capacity;
        return (
          <li key={s.type}>
            <span className="svc-name">
              <Icon name={SERVICE_ICON[s.type]} size={16} />
              {SERVICE_NAMES[s.type]}
            </span>
            {s.needed > 0 ? <Meter value={coverage} /> : <span className="meter na" title="Bu hizmete ihtiyaç duyan kimse yok" />}
            <span className="svc-val">{s.needed > 0 ? pct(coverage) : "—"}</span>
            {!compact && (
              <small className="muted svc-detail">
                {s.buildings} yapı · kapasite {formatNumber(Math.round(s.capacity))} · yük {formatNumber(Math.round(s.load))} {over ? "· kapasite aşıldı" : ""} · ihtiyaç: {SERVICE_AUDIENCE[s.type]}
              </small>
            )}
            {!compact && (
              <button type="button" className="link-btn" onClick={() => session.setLayerService(s.type)}>
                Kapsamı göster
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function InfraPanel() {
  const sim = useUI((s) => s.sim);
  if (!sim) return null;
  const { power, water } = sim.totals;
  return (
    <div className="pp" data-testid="infra-panel">
      <Head icon="bolt" title="Altyapı" eyebrow="Infrastructure" />
      <section>
        <h4 className="h-with">
          <Icon name="bolt" size={16} /> Elektrik
        </h4>
        <Row label="Üretim kapasitesi" value={kw(power.capacity)} />
        <Row label="Tüketim (karşılanan)" value={kw(power.use)} />
        <Row label="Toplam talep" value={kw(power.demand)} />
        <Row label="Boşta kapasite" value={kw(power.available)} tone={power.available <= 0 && power.demand > 0 ? "warn" : undefined} />
        <Meter value={power.capacity > 0 ? power.use / power.capacity : 0} tone="info" />
        {power.unconnected > 0 && <Row label="Şebekeye bağlı olmayan yapı" value={power.unconnected} tone="warn" />}
        {power.unserved > 0 && <Row label="Üretim yetmediği için kesik" value={power.unserved} tone="minus" />}
        <small className="muted">Üretim yetmezse önce eğlence ve ulaşım, sonra ticaret, konut, kamu ve acil hizmetler kesilir; aynı sınıfta en son kurulan önce.</small>
      </section>
      <section>
        <h4 className="h-with">
          <Icon name="drop" size={16} /> Su
        </h4>
        <Row label="Üretim kapasitesi" value={m3(water.capacity)} />
        <Row label="Tüketim (karşılanan)" value={m3(water.use)} />
        <Row label="Toplam talep" value={m3(water.demand)} />
        {water.storageCapacity > 0 && <Row label="Depodaki su" value={`${formatNumber(Math.round(water.stored))} / ${formatNumber(water.storageCapacity)} m³`} />}
        <Meter value={water.capacity > 0 ? water.use / water.capacity : 0} tone="info" />
        {water.unconnected > 0 && <Row label="Şebekeye bağlı olmayan yapı" value={water.unconnected} tone="warn" />}
        {water.unserved > 0 && <Row label="Su yetmediği için kesik" value={water.unserved} tone="minus" />}
        <small className="muted">Pompa ve arıtma tesisi elektrik, santral su ister: ikisini de birbirine bağla.</small>
      </section>
      <section>
        <h4>Hizmet kapsamı</h4>
        <ServiceList compact />
      </section>
      <div className="pp-actions">
        <button type="button" className="btn" onClick={() => session.setNetworkKind("power")}>
          <Icon name="pylon" size={18} /> Hat çek
        </button>
        <button type="button" className="btn" onClick={() => session.setNetworkKind("water")}>
          <Icon name="drop" size={18} /> Boru döşe
        </button>
        <button type="button" className="btn" onClick={() => session.openStats("energy")}>
          <Icon name="chart" size={18} /> Ayrıntılar
        </button>
      </div>
    </div>
  );
}
