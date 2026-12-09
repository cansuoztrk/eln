import { ALL_LINE_MODES, MODES, type LineModeId } from "../game/catalog/transport";
import { SERIES } from "./common/palette";
import type { IconName } from "./common/icons";
import type { ModeView } from "../game/sim/transitStats";

/**
 * Hat türlerinin arayüzdeki adlandırması: simge, durak sözcükleri (Türkçe hâl ekleriyle elle
 * çekimlenmiş; durak yapılarının adları `MODES[mode].stopBuildings` ile aynı sıradadır) ve hat
 * aracındaki kısa açıklama. Açıklamalar yalnızca kodda gerçekten olanı söyler.
 */

export const MODE_ICON: Readonly<Record<LineModeId, IconName>> = {
  bus: "bus",
  ferry: "ferry",
  tram: "tram",
  metro: "metro",
  rail: "train",
  highSpeedRail: "hsr",
  air: "plane",
};

/**
 * Grafiklerde türün rengi: doğrulanmış paletin sırası `ALL_LINE_MODES` sırasıyla (otobüs mavi,
 * feribot turuncu, tramvay su yeşili, metro sarı, banliyö pembe, hızlı tren yeşil, hava yolu mor).
 * Hangi türler görünürse görünsün her tür hep aynı rengi taşır.
 */
export const MODE_SERIES: Readonly<Record<LineModeId, string>> = Object.fromEntries(ALL_LINE_MODES.map((m, i) => [m, SERIES[i]])) as Record<LineModeId, string>;

/** Ulaşım istatistiklerinde türün bölümü: banliyö treninin bölümü "Banliyö", uçuşlarınki "Hava ulaşımı". */
export const MODE_VIEW_LABELS: Readonly<Record<ModeView, string>> = {
  tram: "Tramvay",
  metro: "Metro",
  rail: "Banliyö",
  highSpeedRail: "Hızlı tren",
  air: "Hava ulaşımı",
};

/** Aktarma ve tür listelerinde türün adı: havalimanında uçağa geçen yolcu için "Uçak". */
export function modeLabel(m: LineModeId): string {
  return m === "air" ? "Uçak" : MODES[m].name;
}

export interface StopWords {
  /** Durak yapısı (yalın): "otobüs durağı". */
  kind: string;
  /** Yönelme hâli: "otobüs durağına". */
  dat: string;
  /** Belirtme hâli: "otobüs durağını". */
  acc: string;
  /** Hat ayrıntısındaki sayım sözcüğü: "4 durak". */
  count: string;
}

export const STOP_WORDS: Readonly<Record<LineModeId, StopWords>> = {
  bus: { kind: "otobüs durağı", dat: "otobüs durağına", acc: "otobüs durağını", count: "durak" },
  ferry: { kind: "feribot terminali", dat: "feribot terminaline", acc: "feribot terminalini", count: "terminal" },
  tram: { kind: "tramvay durağı ya da istasyonu", dat: "tramvay durağına ya da istasyonuna", acc: "tramvay durağını ya da istasyonunu", count: "durak" },
  metro: { kind: "metro istasyonu ya da aktarma istasyonu", dat: "metro istasyonuna ya da aktarma istasyonuna", acc: "metro istasyonunu ya da aktarma istasyonunu", count: "istasyon" },
  rail: { kind: "tren istasyonu ya da şehirlerarası istasyon", dat: "tren istasyonuna ya da şehirlerarası istasyona", acc: "tren istasyonunu ya da şehirlerarası istasyonu", count: "istasyon" },
  highSpeedRail: { kind: "hızlı tren garı ya da şehirlerarası istasyon", dat: "hızlı tren garına ya da şehirlerarası istasyona", acc: "hızlı tren garını ya da şehirlerarası istasyonu", count: "istasyon" },
  air: { kind: "bölgesel havalimanı ya da yolcu terminali", dat: "bölgesel havalimanına ya da yolcu terminaline", acc: "bölgesel havalimanını ya da yolcu terminalini", count: "havalimanı" },
};

/** Hat aracında durak seçilmeden önce gösterilen kısa açıklama. */
export const MODE_TIPS: Readonly<Record<LineModeId, string>> = {
  bus: "Otobüs duraklar arasında yol ağındaki en hızlı güzergâhı kullanır.",
  ferry: "İki terminal arasında denize tıklarsan feribot oradan geçer (kıyıyı dolaşmak ya da köprünün altından geçmek için).",
  tram: "Tramvay duraklar arasında tramvay raylarındaki en hızlı yolu izler. Hattın raylarına bağlı bir tramvay deposu gerekir; araçlar satın alınır.",
  metro: "Metro tünellerdeki en hızlı yolu izler; istasyonların altından geçen tüneller birbirine bağlı olmalı. Hattın tünellerine bağlı bir metro deposu gerekir; trenler satın alınır.",
  rail: "Banliyö treni banliyö ve hızlı tren raylarındaki en hızlı yolu izler. Hattın raylarına bağlı bir tren deposu gerekir; trenler satın alınır.",
  highSpeedRail: "Hızlı tren hızlı tren ve banliyö raylarını kullanır; her rayda o rayın hız sınırına uyar. Uzun peron ve hattın raylarına bağlı bir tren deposu gerekir.",
  air: "Uçuş hattı iki havalimanı arasında ya da bir havalimanından harita dışındaki bir şehre çalışır. Uçaklar satın alınır ve ana üssün apron park yerlerinde durur; pist uçağa yetecek uzunlukta olmalı.",
};

/** Hat türünün başlığı: "Tramvay hattı". */
export function modeLineTitle(mode: LineModeId): string {
  return `${MODES[mode].name} hattı`;
}

