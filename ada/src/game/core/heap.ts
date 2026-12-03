/**
 * İkili en-küçük yığın (öncelik kuyruğu). Anahtar eşitse `tie` küçük olan önce çıkar; böylece
 * aynı süreli düğümlerin işlenme sırası kimlik numaralarına değil sabit bir ölçüte (kare
 * numarası) bağlı kalır ve sonuçlar belirlenimci olur.
 */
export class MinHeap {
  private keys: Float64Array;
  private ties: Float64Array;
  private vals: Int32Array;
  size = 0;

  constructor(capacity = 64) {
    this.keys = new Float64Array(capacity);
    this.ties = new Float64Array(capacity);
    this.vals = new Int32Array(capacity);
  }

  clear(): void {
    this.size = 0;
  }

  private grow(): void {
    const n = this.keys.length * 2;
    const k = new Float64Array(n);
    const t = new Float64Array(n);
    const v = new Int32Array(n);
    k.set(this.keys);
    t.set(this.ties);
    v.set(this.vals);
    this.keys = k;
    this.ties = t;
    this.vals = v;
  }

  private less(a: number, b: number): boolean {
    const ka = this.keys[a];
    const kb = this.keys[b];
    return ka < kb || (ka === kb && this.ties[a] < this.ties[b]);
  }

  private swap(a: number, b: number): void {
    const k = this.keys[a];
    this.keys[a] = this.keys[b];
    this.keys[b] = k;
    const t = this.ties[a];
    this.ties[a] = this.ties[b];
    this.ties[b] = t;
    const v = this.vals[a];
    this.vals[a] = this.vals[b];
    this.vals[b] = v;
  }

  push(key: number, tie: number, value: number): void {
    if (this.size === this.keys.length) this.grow();
    let i = this.size++;
    this.keys[i] = key;
    this.ties[i] = tie;
    this.vals[i] = value;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!this.less(i, p)) break;
      this.swap(i, p);
      i = p;
    }
  }

  /** En küçük anahtar (boşsa Infinity). */
  peekKey(): number {
    return this.size ? this.keys[0] : Infinity;
  }

  /** En küçük öğeyi çıkarır; `out[0]` anahtar, dönüş değeri öğe. */
  pop(out?: { key: number }): number {
    const v = this.vals[0];
    if (out) out.key = this.keys[0];
    const last = --this.size;
    if (last > 0) {
      this.keys[0] = this.keys[last];
      this.ties[0] = this.ties[last];
      this.vals[0] = this.vals[last];
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < last && this.less(l, m)) m = l;
        if (r < last && this.less(r, m)) m = r;
        if (m === i) break;
        this.swap(i, m);
        i = m;
      }
    }
    return v;
  }
}
