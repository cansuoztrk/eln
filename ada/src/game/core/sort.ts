/**
 * `keys[0..n)` ile `ids[0..n)` çiftlerini anahtara, eşitlikte kimliğe göre artan sıralar (yerinde).
 *
 * `(a, b) => a.key - b.key || a.id - b.id` karşılaştırmasıyla yapılan sıralamayla aynı sırayı verir
 * (kimlikler tekil olduğundan doğru sıra tektir); karşılaştırma işlevi çağrılmadığı ve nesne
 * oluşturulmadığı için sık çağrılan yerlerde (konut başına erişim listeleri) birkaç kat hızlıdır.
 * Küçük parçalar araya sokmayla, sonra parçalar ikişer ikişer birleştirilerek sıralanır.
 * `tmpKeys` ve `tmpIds` en az `n` uzunluğunda yardımcı alanlardır. Anahtarlarda NaN olmamalıdır.
 */
export function sortByKeyThenId(keys: Float64Array, ids: Int32Array, n: number, tmpKeys: Float64Array, tmpIds: Int32Array): void {
  const RUN = 16;
  for (let lo = 0; lo < n; lo += RUN) {
    const hi = Math.min(lo + RUN, n);
    for (let i = lo + 1; i < hi; i++) {
      const k = keys[i];
      const d = ids[i];
      let j = i - 1;
      while (j >= lo && (keys[j] > k || (keys[j] === k && ids[j] > d))) {
        keys[j + 1] = keys[j];
        ids[j + 1] = ids[j];
        j--;
      }
      keys[j + 1] = k;
      ids[j + 1] = d;
    }
  }
  let srcK = keys;
  let srcI = ids;
  let dstK = tmpKeys;
  let dstI = tmpIds;
  for (let width = RUN; width < n; width *= 2) {
    for (let lo = 0; lo < n; lo += 2 * width) {
      const mid = Math.min(lo + width, n);
      const hi = Math.min(lo + 2 * width, n);
      let i = lo;
      let j = mid;
      let o = lo;
      while (i < mid && j < hi) {
        if (srcK[j] < srcK[i] || (srcK[j] === srcK[i] && srcI[j] < srcI[i])) {
          dstK[o] = srcK[j];
          dstI[o++] = srcI[j++];
        } else {
          dstK[o] = srcK[i];
          dstI[o++] = srcI[i++];
        }
      }
      while (i < mid) {
        dstK[o] = srcK[i];
        dstI[o++] = srcI[i++];
      }
      while (j < hi) {
        dstK[o] = srcK[j];
        dstI[o++] = srcI[j++];
      }
    }
    const k = srcK;
    srcK = dstK;
    dstK = k;
    const d = srcI;
    srcI = dstI;
    dstI = d;
  }
  if (srcK !== keys) {
    keys.set(srcK.subarray(0, n));
    ids.set(srcI.subarray(0, n));
  }
}
