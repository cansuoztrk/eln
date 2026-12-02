# ADA — Yaşayan Takımadalar

Tarayıcıda çalışan, izometrik 2.5B bir ada ve şehir kurma oyunu. Rastgele üretilen bir
takımadada başlangıç adasına yerleşir, yollar çizer, yapılar kurar, araziyi düzenler ve
bütçen yettikçe yeni adaları keşfedersin.

**Bütün görseller kodla üretilir.** Hazır görsel, doku, model, sprite, font ya da ses dosyası
yoktur: adalar gürültü fonksiyonlarıyla, yapılar kod içindeki küçük bir model kitiyle, deniz
ve gökyüzü gölgelendiricilerle, logo ve simgeler SVG yollarıyla çizilir. Oyun çalışırken
hiçbir dış adrese istek yapmaz; analitik ya da izleme yoktur.

> Bu klasör, depodaki ELNARE sitesinden bağımsız bir Vite projesidir. Kökteki Next.js
> uygulaması bu klasörü derlemez ve denetlemez (`tsconfig.json` ve ESLint yok sayar).

## Çalıştırma

Node 20.19+ ya da 22.12+ gerekir (Vite 8).

```bash
cd ada
npm install
npm run dev          # http://localhost:5173
```

| Komut | Ne yapar |
| --- | --- |
| `npm run dev` | Geliştirme sunucusu |
| `npm run build` | Tip denetimi + üretim derlemesi (`dist/`) |
| `npm run preview` | Derlenmiş sürümü yerelde sunar |
| `npm run check` | Tip denetimi + lint + birim testleri (commit öncesi) |
| `npm run test` | Birim testleri (Vitest; dünya üretimi, kurallar, kayıt biçimi) |
| `npm run test:e2e` | Uçtan uca duman testi (Playwright); önce `npm run build` |

`dist/` klasörü statik dosyalardan oluşur (`base: "./"`), herhangi bir statik sunucuya
ya da bir alt klasöre konabilir. Tarayıcının **WebGL 2** desteklemesi gerekir.

## Nasıl oynanır

Ana menüden **Yeni oyun**: ad, harita tohumu, harita boyutu (küçük/orta/büyük) ve zorluk
(Rahat, Dengeli, Zorlu, Yaratıcı = sınırsız bütçe) seçilir; harita önizlemesi seçimle
birlikte güncellenir. Aynı tohum ve boyut her zaman aynı takımadayı üretir.

- **İnşa (B):** kategoriden yapı seç, haritada yerini göster. İmleç kutusu maliyeti,
  hafriyat/dolgu bedelini, kesilecek ağaçları, yol bağlantısını ve kurulamıyorsa nedenini
  söyler. Yapılar yola dönük yerleşir; **R** ile döndürülür.
- **Yol (Y):** basılı tutup sürükle. Shift ya da "Yol kaldır" seçeneğiyle siler.
- **Yık (X):** yapıya tıkla (harcananın yarısı iade edilir) ya da yolda sürükle.
- **Arazi (T):** yükselt, alçalt, düzleştir, yumuşat, ağaç dik/kes, zemin boya, denizde
  yeni ada. Her işlemin bedeli değişen hacimden hesaplanır.
- **Adalar (I):** keşfedilmemiş adaların arazi özeti ve keşif bedeli. Keşfedilen adaya
  yapı kurulabilir.
- Bir yapıya tıklayınca sağ panelde ayrıntılar, kapasite, yükseltme ve yıkım çıkar.

### Kontroller

| Fare | |
| --- | --- |
| Sol tık | Seç · yerleştir · uygula |
| Sol sürükle | Kamerayı kaydır (yol ve arazi araçlarında çizer) |
| Sağ tık | Aracı bırak, seçime dön |
| Sağ / orta sürükle | Her araçta kamerayı kaydır |
| Tekerlek | İmlecin olduğu yere yakınlaş / uzaklaş |

| Klavye | |
| --- | --- |
| W A S D / oklar | Kamerayı kaydır |
| Q / E | Kamerayı 90° döndür |
| + / − | Yakınlaş / uzaklaş |
| R | Yerleştirilen yapıyı döndür |
| B · 1–6 | İnşa menüsü · kategoriler |
| V · Y · X · T · I | Seç · Yol · Yık · Arazi · Adalar |
| Esc | İptal · pencereyi kapat · oyun menüsü |
| Delete | Seçili yapıyı yık (ikinci basışta) |
| F · Home | Seçili yapıya git · başlangıç adasına dön |
| G · M · H | Izgara · mini harita · kontroller |
| Ctrl + S | Kaydet |

**Dokunmatik:** tek parmak kaydırır (yol ve arazi araçlarında çizer), iki parmak kıstırarak
yakınlaştırır ve kaydırır. İnşada dokunulan yer önce önizlenir, "Kur" ile onaylanır. Dar
ekranda araç çubuğu alta iner, paneller alttan açılır.

## Kayıtlar

- Oyunlar tarayıcının **IndexedDB** deposunda tutulur (oyun verisi ve liste özeti tek
  işlemde yazılır; yarım kayıt oluşmaz). Ayarlar `localStorage`'dadır.
- Otomatik kayıt varsayılan olarak 2 dakikada bir (Ayarlar'dan 1/2/5/10 dk ya da kapalı).
  Sekme gizlenince ya da kapanırken de kaydedilir. Ctrl+S elle kaydeder.
- Kayıtlı oyunlar penceresinden kayıt **JSON dosyası olarak dışa aktarılır** ve geri
  **içe aktarılır**. Tarayıcı verisi silinirse kayıtlar da silinir; önemli oyunları dosyaya
  aktarmak iyi olur.
- Gizli pencere gibi IndexedDB'nin kullanılamadığı durumlarda kayıtlar yalnızca bellekte
  tutulur ve arayüz bunu açıkça yazar.

## Sürüm durumu: Aşama 1

### Bitenler

- Tohumdan üretilen takımadalar: 3 harita boyutu, 4 ada iklimi (ılıman, tropik, dağlık,
  kurak), her adanın gerçek arazisinden hesaplanan özeti ve keşif bedeli.
- İzometrik 3B görünüm: kaydırma (atalet ile), imlece yakınlaşma, 90° döndürme, mini
  harita, başlangıca dön, bütün takımada görünümü.
- 6 kategoride 42 yapı; her birinin kendi kodla üretilmiş modeli, 15'inin yükseltmesi var.
  Yer şartları: kara, kıyı (iskele/liman önünde derin su ister, sığ kıyıyı doldurur),
  kumsal (plaj).
- Yol çizme/kaldırma (kavşaklar, kaldırım ve şerit çizgileri), yol bağlantısı denetimi.
- Arazi araçları ve denizde yeni ada oluşturma; yapı ve yolların altı korunur.
- Bütçe: harcama, iade ve son işlemler listesi; zorluk seviyeleri; sınırsız bütçe modu.
- Kayıt sistemi: otomatik/elle kayıt, kopya olarak kaydetme, yeniden adlandırma, silme,
  dosyaya aktarma ve dosyadan alma; çıkışta kaydedilmemiş değişiklik uyarısı.
- Türkçe arayüz: ana menü, yeni oyun, kayıtlar, ayarlar (gölge, çözünürlük, hareket
  azaltma, otomatik kayıt, ızgara, otomatik yön, tekerlek yönü), kontroller penceresi.
- Masaüstü, tablet ve telefon yerleşimleri; dokunmatik kontroller.

### Henüz olmayanlar

Bunlar oyunda **yoktur**; arayüz de varmış gibi göstermez:

- **Zaman akışı**, takvim ve oyun hızı denetimi (Aşama 2).
- **Vatandaşlar**, nüfus, mutluluk, iş gücü; **gelir** ve aylık **bakım giderlerinin**
  kesilmesi (Aşama 2). Yapı panellerindeki konut/iş/hizmet/elektrik/su değerleri yapının
  kapasitesidir; bunları kullanan bir simülasyon henüz yoktur. Bütçe yalnızca harcama ve
  iadelerle değişir.
- Elektrik ve su şebekesi, hizmet kapsamı hesabı (Aşama 2).
- **Feribot hatları, köprüler**, toplu taşıma, araç ve yaya trafiği (Aşama 3). Feribot
  iskelesi, liman, istasyon ve havalimanı şimdilik yalnızca yapı olarak kurulur.
- **Hava durumu, gece-gündüz**, olaylar, görevler, başarımlar (Aşama 4). Denizdeki bulut
  gölgeleri yalnızca görsel bir ayrıntıdır, hava sistemi değildir.
- **Ses ve müzik** (Aşama 4; kodla üretilecek).
- Geri al / yinele.

## Klasör yapısı

```
src/
  game/         saf oyun mantığı (DOM yok): dünya üretimi, katalog, kurallar, ekonomi, kayıt biçimi
  engine/       three.js çizim motoru: arazi, deniz, ağaç, yol, yapı katmanları, kamera
  session/      oyun ile motoru bağlayan oturum, araçlar, Web Worker'da harita üretimi
  input/        fare, dokunmatik ve tekerlek girdisi
  persistence/  IndexedDB kayıtları, ayarlar
  store/        arayüz durumu (Zustand)
  ui/           React arayüzü: menü, HUD, pencereler, mini harita
  styles/       tek CSS dosyası (sistem yazı tipleri)
tests/          birim testleri
e2e/            uçtan uca duman testi
docs/           mimari ve yol haritası
```

Ayrıntılar: [`docs/MIMARI.md`](docs/MIMARI.md) · [`docs/YOL_HARITASI.md`](docs/YOL_HARITASI.md)
