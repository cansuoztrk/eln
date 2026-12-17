import { AIRCRAFT, VIRTUAL_DESTINATIONS } from "../../game/catalog/air";
import { categoryKey, isBuildingAvailable, isTrackAvailable, VISIBLE_CATEGORIES } from "../../game/catalog/availability";
import { BUILDINGS, maxLevel } from "../../game/catalog/buildings";
import { TRACK_TYPES } from "../../game/catalog/rail";
import { BRIDGE_TYPES, ROAD_TYPES } from "../../game/catalog/transport";
import { TRAVELERS } from "../../game/sim/balance";
import { FACTORS } from "../../game/sim/HappinessSystem";
import { INFO_LAYERS } from "../../game/sim/overlays";
import { MAP_SIZES } from "../../game/world/generator";
import { BIOME_NAMES } from "../../game/world/terrain";
import { closeDialog } from "../../store/ui";
import { Dialog } from "../common/Dialog";
import { RELEASE } from "./release";

const MOUSE: [string, string][] = [
  ["Sol tık", "Seç · yerleştir · uygula"],
  ["Sol sürükle", "Kamerayı kaydır (yol, ray, şebeke ve arazi araçlarında çizer)"],
  ["Sağ tık", "Aracı bırak, seçime dön"],
  ["Sağ ya da orta sürükle", "Her araçta kamerayı kaydır"],
  ["Tekerlek", "İmlecin olduğu yere yakınlaş / uzaklaş"],
  ["Shift + sürükle (yol, şebeke, ray)", "Yolu, hattı, boruyu ya da rayı kaldır"],
  ["Tık (hat aracı)", "Durağı, istasyonu ya da havalimanını hatta ekle; feribot hattında denize tıklayınca ara nokta"],
];

const KEYS: [string, string][] = [
  ["W A S D / oklar", "Kamerayı kaydır"],
  ["Q / E", "Kamerayı 90° döndür"],
  ["+ / −", "Yakınlaş / uzaklaş"],
  ["R", "Yerleştirilen yapıyı döndür"],
  ["Boşluk", "Zamanı duraklat / sürdür"],
  ["Shift + 1 · 2 · 3", "Oyun hızı 1× · 2× · 3× (Shift + 0 duraklatır)"],
  ["B · " + categoryKeys(), "İnşa menüsü · kategoriler"],
  ["V · Y · O · N · X · T · I", "Seç · Yol · Hat · Şebeke · Yık · Arazi · Adalar"],
  ["L · C", "Bilgi katmanları arasında geç · şehir istatistikleri"],
  ["Esc", "İptal · pencereyi kapat · oyun menüsü"],
  ["Delete", "Seçili yapıyı yık (ikinci basışta)"],
  ["F · Home", "Seçili yapıya git · başlangıç adasına dön"],
  ["G · M · H", "Izgara · mini harita · bu pencere"],
  ["Ctrl + S", "Kaydet"],
];

const TOUCH: [string, string][] = [
  ["Tek parmak sürükle", "Kaydır (yol, ray, şebeke ve arazi araçlarında çizer)"],
  ["İki parmak", "Kıstırarak yakınlaş, birlikte sürükleyerek kaydır"],
  ["Dokun", "Seç · yapı yerini belirle, sonra \"Kur\" ile onayla · hat aracında durağı hatta ekle"],
  ["Sağ alttaki düğmeler", "Döndür, yakınlaş, başlangıca dön"],
];

// Sayılar katalogdan okunur; metin elle güncellenmeyi unutup yanlış bilgi vermesin. Yalnızca bu
// sürümde kurulabilen yapılar sayılır (ulaşım biçimi kapalı olanlar inşa menüsünde yoktur).
const AVAILABLE = BUILDINGS.filter(isBuildingAvailable);
const UPGRADABLE = AVAILABLE.filter((b) => maxLevel(b) > 1).length;
const TRACKS = Object.values(TRACK_TYPES).filter((t) => isTrackAvailable(t.id)).length;

/** Kategori kısayolları: "1–9" ya da onuncu kategori varsa "1–9, 0". */
function categoryKeys(): string {
  const n = VISIBLE_CATEGORIES.length;
  return n <= 9 ? `1–${n}` : `1–9, ${categoryKey(9)}`;
}

const DONE = [
  `Rastgele üretilen takımadalar: tohum, ${Object.keys(MAP_SIZES).length} harita boyutu, ${Object.keys(BIOME_NAMES).length} ada iklimi`,
  "İzometrik 3B görünüm: kaydırma, yakınlaşma, 90° döndürme, mini harita",
  `${VISIBLE_CATEGORIES.length} kategoride ${AVAILABLE.length} yapı, her biri kendi modeliyle; ${UPGRADABLE} tanesi yükseltilebilir`,
  "Yol çizme ve kaldırma, arazi düzenleme, yeni ada oluşturma, ada keşfi",
  "Zaman: 1 Ocak 2026'dan başlayan takvim, duraklatma ve üç hız, ayarlanabilir gün uzunluğu",
  "Nüfus: elektriği ve suyu olan konutlara hane hane taşınma, iş, eğitim, yaş grupları",
  `Mutluluk: ${FACTORS.length} etkenden, yavaş değişen ve nedeni açıklanan; mutsuz haneler zamanla ayrılır`,
  "Ekonomi: konut ve ticari vergi, bakım ve üretim giderleri, ay sonu hesabı, tahmin ve raporlar",
  "Elektrik hatları ve su boruları: şebekeler, öncelikli kesinti, su kulesi deposu",
  `Hizmet kapsamı: yarıçap, kapasite ve personelle; ${INFO_LAYERS.length} bilgi katmanı ve lejantları (${INFO_LAYERS.map((l) => l.name.toLocaleLowerCase("tr")).join(", ")})`,
  "Şehir istatistikleri: gerçek geçmişten grafikler ve tablolar",
  "Kayıt: otomatik ve elle kayıt, kopya kaydetme, dosyaya dışa aktarma ve dosyadan içe aktarma",
  `Yol ağı: ${Object.keys(ROAD_TYPES).length} yol türü (hız sınırı ve şerit kapasitesiyle), kavşaklar, ${Object.keys(BRIDGE_TYPES).length} köprü türü; yapılar çevrelerindeki yola girişten bağlanır`,
  "Rota: yol ağı üzerinden en hızlı güzergâh; hizmet kapsamı ve işe gidiş yol üzerindeki süreyle",
  "Trafik: günün yolculukları saat saat yollara yüklenir; kapasite aşılınca hız düşer, sürücüler tıkanıklığa göre yol seçer",
  "Otobüs ve feribot hatları: durak ve terminaller, sefer aralığı, araç kapasitesi, yolcu, bilet geliri ve işletme gideri",
  "Hat düzenleyicisi: durak sona, araya ya da başa eklenir; sürükleyerek ya da oklarla sıralanır; yön çevrilir; hattın adı ve rengi seçilir",
  `Raylı sistemler: ${TRACKS} ray ve pist türü; tramvay, metro (yer altı görünümüyle), banliyö ve hızlı tren; satın alınan trenler, depolar, sefer saatleri ve gece seferi`,
  `Havacılık: pist, taksi yolu, terminal, park yeri ve kule; ${Object.keys(AIRCRAFT).length} uçak türü, ${VIRTUAL_DESTINATIONS.length} harita dışı varış; uçuş tarifesi, pist kuyruğu, kalkış ve varış panosu`,
  `Çok türlü yolculuk: ${TRAVELERS.profiles.length} tercih profili (${TRAVELERS.profiles.map((p) => p.name.toLocaleLowerCase("tr")).join(", ")}), aktarma, aktarma merkezleri, istasyon kalabalığı`,
  "Yollarda araçlar, otobüsler ve feribotlar, raylarda trenler, havada uçaklar (simülasyonun temsili; ayarlardan kapatılabilir), gece ve gündüz (yalnızca görünüm)",
];

const LATER = [
  "Tren sinyalizasyonu, trafik ışıklarının ayarı, gelişmiş yük taşımacılığı",
  "Hava durumu, afetler, olaylar, görevler ve sesler",
  "Çok oyunculu oyun ve çevrimiçi paylaşım",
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
          <h3>Bu sürümde (Aşama {RELEASE.phase})</h3>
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
            Hizmet kapsamı ve işe gidiş yol ağı üzerindeki süreyle ölçülür; yola bağlı olmayan yapıya kimse ulaşamaz. Yollardaki her araç o saatte yolda olan bir aracı gösterir ve izlenebilsin diye ağır çekimde gider; trenler ve uçaklar da tarifelerini aynı ağır çekimde oynatır. Gece ve gündüz yalnızca görünümdür; simülasyonu değiştirmez.
          </p>
        </section>
      </div>
    </Dialog>
  );
}
