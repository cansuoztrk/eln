/**
 * Sayılara Türkçe hâl eki. Ek, sayının okunuşundaki son kelimeye göre seçilir: 60 "altmış"
 * → 60'a, 75 "yetmiş beş" → 75'e, 20 "yirmi" → 20'ye, 40 "kırk" → 40'tan. Sayı arayüzde
 * değişebildiği için ek elle yazılmaz.
 */

/** Okunuşun son kelimesi: son ünlüsü ve sonu (ünlü mü, sert ünsüz mü). */
interface Ending {
  vowel: "a" | "e" | "ı" | "i" | "o" | "ö" | "u" | "ü";
  endsWithVowel: boolean;
  hard: boolean;
}

const UNITS: Record<number, Ending> = {
  1: { vowel: "i", endsWithVowel: false, hard: false }, // bir
  2: { vowel: "i", endsWithVowel: true, hard: false }, // iki
  3: { vowel: "ü", endsWithVowel: false, hard: true }, // üç
  4: { vowel: "ö", endsWithVowel: false, hard: true }, // dört
  5: { vowel: "e", endsWithVowel: false, hard: true }, // beş
  6: { vowel: "ı", endsWithVowel: true, hard: false }, // altı
  7: { vowel: "i", endsWithVowel: true, hard: false }, // yedi
  8: { vowel: "i", endsWithVowel: false, hard: false }, // sekiz
  9: { vowel: "u", endsWithVowel: false, hard: false }, // dokuz
};

const TENS: Record<number, Ending> = {
  1: { vowel: "o", endsWithVowel: false, hard: false }, // on
  2: { vowel: "i", endsWithVowel: true, hard: false }, // yirmi
  3: { vowel: "u", endsWithVowel: false, hard: false }, // otuz
  4: { vowel: "ı", endsWithVowel: false, hard: true }, // kırk
  5: { vowel: "i", endsWithVowel: true, hard: false }, // elli
  6: { vowel: "ı", endsWithVowel: false, hard: true }, // altmış
  7: { vowel: "i", endsWithVowel: false, hard: true }, // yetmiş
  8: { vowel: "e", endsWithVowel: false, hard: false }, // seksen
  9: { vowel: "a", endsWithVowel: false, hard: false }, // doksan
};

const ZERO: Ending = { vowel: "ı", endsWithVowel: false, hard: false }; // sıfır
const HUNDRED: Ending = { vowel: "ü", endsWithVowel: false, hard: false }; // yüz
const THOUSAND: Ending = { vowel: "i", endsWithVowel: false, hard: false }; // bin
const MILLION: Ending = { vowel: "o", endsWithVowel: false, hard: false }; // milyon
const BILLION: Ending = { vowel: "a", endsWithVowel: false, hard: false }; // milyar

function endingOf(value: number): Ending {
  const n = Math.abs(Math.round(value));
  if (n === 0) return ZERO;
  if (n % 10 !== 0) return UNITS[n % 10];
  if (n % 100 !== 0) return TENS[(n / 10) % 10];
  if (n % 1000 !== 0) return HUNDRED;
  if (n % 1_000_000 !== 0) return THOUSAND;
  if (n % 1_000_000_000 !== 0) return MILLION;
  return BILLION;
}

const BACK = new Set(["a", "ı", "o", "u"]);

/** İki yönlü ünlü uyumu: a / e. */
const two = (e: Ending) => (BACK.has(e.vowel) ? "a" : "e");
/** Dört yönlü ünlü uyumu: ı / i / u / ü. */
const four = (e: Ending) => ({ a: "ı", ı: "ı", e: "i", i: "i", o: "u", u: "u", ö: "ü", ü: "ü" })[e.vowel];

export type TurkishCase = "dative" | "genitive" | "accusative" | "ablative" | "locative";

/** Yalnızca ek: 60, "dative" → "a" (kesme işareti eklenmez). */
export function numberSuffix(n: number, c: TurkishCase): string {
  const e = endingOf(n);
  switch (c) {
    case "dative":
      return (e.endsWithVowel ? "y" : "") + two(e);
    case "genitive":
      return (e.endsWithVowel ? "n" : "") + four(e) + "n";
    case "accusative":
      return (e.endsWithVowel ? "y" : "") + four(e);
    case "ablative":
      return (e.hard ? "t" : "d") + two(e) + "n";
    case "locative":
      return (e.hard ? "t" : "d") + two(e);
  }
}

/** Sayı (ya da biçimlenmiş metni) + kesme işareti + ek: withSuffix(60, "dative") → "60'a". */
export function withSuffix(n: number, c: TurkishCase, text: string = String(n)): string {
  return `${text}'${numberSuffix(n, c)}`;
}
