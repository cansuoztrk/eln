/**
 * İsteğe bağlı süre ölçümü (yalnızca `npm run bench` ve geliştirici ölçümleri). Simülasyon
 * sonucunu hiçbir şekilde etkilemez: yalnızca adlandırılmış bölümlerin süresini toplar.
 * Kapalıyken (null) hiçbir çağrı yapılmaz.
 */
export class Timings {
  readonly total = new Map<string, number>();
  readonly count = new Map<string, number>();
  private readonly stack: { name: string; t: number }[] = [];

  start(name: string): void {
    this.stack.push({ name, t: performance.now() });
  }

  stop(): void {
    const top = this.stack.pop();
    if (!top) return;
    const ms = performance.now() - top.t;
    this.total.set(top.name, (this.total.get(top.name) ?? 0) + ms);
    this.count.set(top.name, (this.count.get(top.name) ?? 0) + 1);
  }

  /** Bir bölümün çağrı başına ortalaması (ms). */
  mean(name: string): number {
    const c = this.count.get(name) ?? 0;
    return c > 0 ? (this.total.get(name) ?? 0) / c : 0;
  }

  reset(): void {
    this.total.clear();
    this.count.clear();
    this.stack.length = 0;
  }
}
