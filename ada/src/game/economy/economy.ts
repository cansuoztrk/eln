export type TransactionKind =
  | "build"
  | "upgrade"
  | "demolish"
  | "road"
  | "bridge"
  | "transit"
  /** Ray, tünel, ray köprüsü ve yol üstü geçit. */
  | "rail"
  /** Raylı hat aracı alımı ve satışı. */
  | "vehicles"
  | "network"
  | "terrain"
  | "region"
  // Ay sonu kayıtları (şehir simülasyonu):
  | "tax"
  | "operating"
  | "upkeep"
  | "utility"
  | "service";

export interface Transaction {
  id: number;
  /** Gerçek zaman damgası (ms). */
  at: number;
  /** Oyun içi zaman (01.01.2026'dan bu yana oyun dakikası). Aşama 1 kayıtlarında yoktur. */
  gameTime?: number;
  amount: number;
  label: string;
  kind: TransactionKind;
}

export interface EconomyState {
  money: number;
  unlimited: boolean;
  ledger: Transaction[];
  spent: number;
  refunded: number;
  nextTxId: number;
  /** Aşama 2 (yoksa 0). */
  income?: number;
  expense?: number;
}

const LEDGER_LIMIT = 80;

/**
 * Bütçe: yalnızca gerçekten yapılan işlemlerle değişir. İnşaat harcaması parayı aşamaz;
 * ay sonu kayıtları (`settle`) ise bütçeyi eksiye düşürebilir: kent borçlanır ama hiçbir
 * yapı kendiliğinden silinmez.
 */
export class Economy {
  money: number;
  unlimited: boolean;
  ledger: Transaction[] = [];
  spent = 0;
  refunded = 0;
  /** Ay sonu kayıtlarının toplam geliri ve gideri. */
  income = 0;
  expense = 0;
  private nextTxId = 1;
  /** Oyun saati (kayıtlara oyun içi tarih yazmak için). */
  clock: (() => number) | null = null;

  constructor(money: number, unlimited: boolean) {
    this.money = money;
    this.unlimited = unlimited;
  }

  canAfford(cost: number): boolean {
    return this.unlimited || cost <= this.money;
  }

  /** Harcamayı yapar; yetmiyorsa hiçbir şeyi değiştirmeden false döner. */
  spend(cost: number, label: string, kind: TransactionKind): boolean {
    if (cost < 0 || !Number.isFinite(cost)) throw new Error("Geçersiz tutar");
    if (!this.canAfford(cost)) return false;
    if (!this.unlimited) this.money -= cost;
    this.spent += cost;
    this.record(-cost, label, kind);
    return true;
  }

  refund(amount: number, label: string, kind: TransactionKind): void {
    if (amount <= 0 || !Number.isFinite(amount)) return;
    if (!this.unlimited) this.money += amount;
    this.refunded += amount;
    this.record(amount, label, kind);
  }

  /**
   * Ay sonu kaydı: gelir (+) ya da gider (−). Para eksiye düşebilir. Sınırsız modda
   * kayıt tutulur ama bütçe değişmez.
   */
  settle(amount: number, label: string, kind: TransactionKind): void {
    if (!Number.isFinite(amount) || amount === 0) return;
    if (!this.unlimited) this.money += amount;
    if (amount > 0) this.income += amount;
    else this.expense -= amount;
    this.record(amount, label, kind);
  }

  private record(amount: number, label: string, kind: TransactionKind): void {
    const t: Transaction = { id: this.nextTxId++, at: Date.now(), amount, label, kind };
    if (this.clock) t.gameTime = this.clock();
    this.ledger.unshift(t);
    if (this.ledger.length > LEDGER_LIMIT) this.ledger.length = LEDGER_LIMIT;
  }

  toState(): EconomyState {
    return {
      money: this.money,
      unlimited: this.unlimited,
      ledger: this.ledger.map((t) => ({ ...t })),
      spent: this.spent,
      refunded: this.refunded,
      nextTxId: this.nextTxId,
      income: this.income,
      expense: this.expense,
    };
  }

  static fromState(s: EconomyState): Economy {
    const e = new Economy(s.money, s.unlimited);
    e.ledger = s.ledger.slice(0, LEDGER_LIMIT).map((t) => ({ ...t }));
    e.spent = s.spent;
    e.refunded = s.refunded;
    e.nextTxId = s.nextTxId;
    e.income = s.income ?? 0;
    e.expense = s.expense ?? 0;
    return e;
  }
}

const moneyFmt = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 });

export function formatMoney(value: number): string {
  return `${moneyFmt.format(Math.round(value))} ₺`;
}

/** Bilet ücreti: çeyrek lira adımlarıyla (1,25 ₺); tam liralar küsuratsız (2 ₺). */
export function formatFare(value: number): string {
  return `${new Intl.NumberFormat("tr-TR", { minimumFractionDigits: Number.isInteger(value) ? 0 : 2, maximumFractionDigits: 2 }).format(value)} ₺`;
}

export function formatNumber(value: number, digits = 0): string {
  return new Intl.NumberFormat("tr-TR", { maximumFractionDigits: digits }).format(value);
}

/** 1.250.000 → "1,25 Mn ₺" gibi kısa gösterim (üst çubuk için). */
export function formatMoneyShort(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `${new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2 }).format(value / 1_000_000)} Mn ₺`;
  return formatMoney(value);
}
