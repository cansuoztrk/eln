import { BUILDINGS, CATEGORIES, maxLevel } from "../../game/catalog/buildings";
import { FACTORS } from "../../game/sim/HappinessSystem";
import { INFO_LAYERS } from "../../game/sim/overlays";
import { MAP_SIZES } from "../../game/world/generator";
import { BIOME_NAMES } from "../../game/world/terrain";
import { closeDialog } from "../../store/ui";
import { Dialog } from "../common/Dialog";

const MOUSE: [string, string][] = [
  ["Sol tık", "Seç · yerleştir · uygula"],
  ["Sol sürükle", "Kamerayı kaydır (yol, şebeke ve arazi araçlarında çizer)"],
  ["Sağ tık", "Aracı bırak, seçime dön"],
  ["Sağ ya da orta sürükle", "Her araçta kamerayı kaydır"],
  ["Tekerlek", "İmlecin olduğu yere yakınlaş / uzaklaş"],
  ["Shift + sürükle (yol, şebeke)", "Yolu, hattı ya da boruyu kaldır"],
];

const KEYS: [string, string][] = [
  ["W A S D / oklar", "Kamerayı kaydır"],
  ["Q / E", "Kamerayı 90° döndür"],
  ["+ / −", "Yakınlaş / uzaklaş"],
  ["R", "Yerleştirilen yapıyı döndür"],
  ["Boşluk", "Zamanı duraklat / sürdür"],
  ["Shift + 1 · 2 · 3", "Oyun hızı 1× · 2× · 3× (Shift + 0 duraklatır)"],
  ["B · 1–6", "İnşa menüsü · kategoriler"],
  ["V · Y · N · X · T · I", "Seç · Yol · Şebeke · Yık · Arazi · Adalar"],
  ["L · C", "Bilgi katmanları arasında geç · şehir istatistikleri"],
  ["Esc", "İptal · pencereyi kapat · oyun menüsü"],
  ["Delete", "Seçili yapıyı yık (ikinci basışta)"],
  ["F · Home", "Seçili yapıya git · başlangıç adasına dön"],
  ["G · M · H", "Izgara · mini harita · bu pencere"],
  ["Ctrl + S", "Kaydet"],
];

const TOUCH: [string, string][] = [
  ["Tek parmak sürükle", "Kaydır (yol, şebeke ve arazi araçlarında çizer)"],
  ["İki parmak", "Kıstırarak yakınlaş, birlikte sürükleyerek kaydır"],
  ["Dokun", "Seç · yapı yerini belirle, sonra \"Kur\" ile onayla"],
  ["Sağ alttaki düğmeler", "Döndür, yakınlaş, başlangıca dön"],
];

// Sayılar katalogdan okunur; metin elle güncellenmeyi unutup yanlış bilgi vermesin.
const UPGRADABLE = BUILDINGS.filter((b) => maxLevel(b) > 1).length;

const DONE = [
  `Rastgele üretilen takımadalar: tohum, ${Object.keys(MAP_SIZES).length} harita boyutu, ${Object.keys(BIOME_NAMES).length} ada iklimi`,
  "İzometrik 3B görünüm: kaydırma, yakınlaşma, 90° döndürme, mini harita",
  `${CATEGORIES.length} kategoride ${BUILDINGS.length} yapı, her biri kendi modeliyle; ${UPGRADABLE} tanesi yükseltilebilir`,
  "Yol çizme ve kaldırma, arazi düzenleme, yeni ada oluşturma, ada keşfi",
  "Zaman: 1 Ocak 2026'dan başlayan takvim, duraklatma ve üç hız, ayarlanabilir gün uzunluğu",
  "Nüfus: elektriği ve suyu olan konutlara hane hane taşınma, iş, eğitim, yaş grupları",
  `Mutluluk: ${FACTORS.length} etkenden, yavaş değişen ve nedeni açıklanan; mutsuz haneler zamanla ayrılır`,
  "Ekonomi: konut ve ticari vergi, bakım ve üretim giderleri, ay sonu hesabı, tahmin ve raporlar",
  "Elektrik hatları ve su boruları: şebekeler, öncelikli kesinti, su kulesi deposu",
  `Hizmet kapsamı: yarıçap, kapasite ve personelle; ${INFO_LAYERS.length} bilgi katmanı ve lejantları (${INFO_LAYERS.map((l) => l.name.toLocaleLowerCase("tr")).join(", ")})`,
  "Şehir istatistikleri: gerçek geçmişten grafikler ve tablolar",
  "Kayıt: otomatik ve elle kayıt, kopya kaydetme, dosyaya dışa aktarma ve dosyadan içe aktarma",
];

const LATER = [
  "Trafik, yolculuklar, feribot hatları, köprüler ve toplu taşıma (Aşama 3)",
  "Hava durumu, gece-gündüz, afetler, olaylar, görevler ve sesler (Aşama 4)",
];

function Table({ rows }: { rows: [string, string][] }) {
  return (
    <dl className="keys">
      {rows.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function HelpDialog() {
  return (
    <Dialog
      id="help"
      title="Kontroller ve sürüm durumu"
      eyebrow="How to play"
      wide
      footer={
        <button type="button" className="btn btn-primary" onClick={() => closeDialog("help")}>
          Anladım
        </button>
      }
    >
      <div className="help">
        <section>
          <h3>Fare</h3>
          <Table rows={MOUSE} />
          <h3>Dokunmatik</h3>
          <Table rows={TOUCH} />
        </section>
        <section>
          <h3>Klavye</h3>
          <Table rows={KEYS} />
        </section>
        <section className="help-status">
          <h3>Bu sürümde (Aşama 2)</h3>
          <ul className="ticks">
            {DONE.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
          <h3>Henüz yok</h3>
          <ul className="todo">
            {LATER.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
          <p className="muted small">
            Hizmet alanı kuş uçuşu kare olarak ölçülür; yolculuk süresi değildir. Yollar şimdilik yapıların yola bağlı olup olmadığını belirler, trafik yoktur.
          </p>
        </section>
      </div>
    </Dialog>
  );
}
