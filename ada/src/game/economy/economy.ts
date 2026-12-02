export type TransactionKind = "build" | "upgrade" | "demolish" | "road" | "terrain" | "region";

export interface Transaction {
  id: number;
  /** Gerçek zaman damgası (ms). Oyun içi takvim Aşama 2'de gelecek. */
  at: number;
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
}

const LEDGER_LIMIT = 80;

/** Bütçe: yalnızca gerçekten yapılan işlemlerle değişir. */
export class Economy {
  money: number;
  unlimited: boolean;
  ledger: Transaction[] = [];
  spent = 0;
  refunded = 0;
  private nextTxId = 1;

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

  private record(amount: number, label: string, kind: TransactionKind): void {
    this.ledger.unshift({ id: this.nextTxId++, at: Date.now(), amount, label, kind });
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
    };
  }

  static fromState(s: EconomyState): Economy {
    const e = new Economy(s.money, s.unlimited);
    e.ledger = s.ledger.slice(0, LEDGER_LIMIT).map((t) => ({ ...t }));
    e.spent = s.spent;
    e.refunded = s.refunded;
    e.nextTxId = s.nextTxId;
    return e;
  }
}

const moneyFmt = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 });

export function formatMoney(value: number): string {
  return `${moneyFmt.format(Math.round(value))} ₺`;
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
