# ADA — Yaşayan Takımadalar

Tarayıcıda çalışan, izometrik 2.5B bir ada ve şehir kurma oyunu. Rastgele üretilen bir
takımadada başlangıç adasına yerleşir, yollar çizer, yapılar kurar, araziyi düzenler ve
bütçen yettikçe yeni adaları keşfedersin. **Aşama 2'den beri şehir yaşar:** zaman akar,
elektriği ve suyu olan konutlara haneler taşınır, sakinler işe girer, vergi öder, hizmet
ister; mutluluk, gelir ve giderler gerçek durumdan hesaplanır.

**Bütün görseller kodla üretilir.** Hazır görsel, doku, model, sprite, font ya da ses dosyası
yoktur: adalar gürültü fonksiyonlarıyla, yapılar kod içindeki küçük bir model kitiyle, deniz
ve gökyüzü gölgelendiricilerle, elektrik direkleri ve teller geometriyle, logo ve simgeler
SVG yollarıyla çizilir. Oyun çalışırken hiçbir dış adrese istek yapmaz; analitik ya da
izleme yoktur.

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
| `npm run test` | Birim testleri (Vitest; dünya, kurallar, kayıt, zaman, nüfus, ekonomi, şebekeler, hizmetler, katmanlar) |
| `npm run test:e2e` | Uçtan uca testler (Playwright: duman, yaşayan şehir, masaüstü/telefon yerleşimi); önce `npm run build` |
| `npm run bench` | İsteğe bağlı ölçüm: üç boyutta kentte saat başı simülasyon adımının süresi |

`dist/` klasörü statik dosyalardan oluşur (`base: "./"`), herhangi bir statik sunucuya
ya da bir alt klasöre konabilir. Tarayıcının **WebGL 2** desteklemesi gerekir.

## Nasıl oynanır

Ana menüden **Yeni oyun**: ad, harita tohumu, harita boyutu (küçük/orta/büyük) ve zorluk
(Rahat, Dengeli, Zorlu, Yaratıcı = sınırsız bütçe) seçilir; harita önizlemesi seçimle
birlikte güncellenir. Aynı tohum ve boyut her zaman aynı takımadayı üretir. Oyun
01.01.2026 00:00'da başlar ve zaman 1× hızda akar (Boşluk duraklatır).

### İlk şehir

1. **Konut kur** (İnşa → Konut). Boş konuta kimse taşınmaz: önce elektrik ve su gerekir.
2. **Elektrik:** bir santral kur (ör. rüzgâr türbini) ve **Şebeke (N)** aracıyla konuta hat
   çek. Bitişik yapılar elektriği birbirine iletir.
3. **Su:** su pompası kur ve aynı araçla boru döşe. Pompa elektrik ister; elektrik
   şebekesine bağla.
4. **Zaman akarken** (2× ve 3× hızlandırır) haneler taşınır, çalışanlar aynı adadaki iş
   yerlerine yerleşir. Hastane, okul, polis, itfaiye ve park gibi hizmetler yarıçapları
   içindeki konutları kapsar.
5. **Ay sonu:** biriken vergi geliri ve giderler (bakım, üretim, işletme, yol/hat/boru)
   kasaya işlenir; Bütçe panelinde rapor ve bir sonraki ayın tahmini görünür.

### Araçlar

- **İnşa (B):** kategoriden yapı seç, haritada yerini göster. İmleç kutusu maliyeti,
  hafriyat/dolgu bedelini, kesilecek ağaçları, yol bağlantısını ve kurulamıyorsa nedenini
  söyler. Menüde her yapının bakımı, çalışma şartı ve simülasyonun kullandığı değerleri
  (kapasite, elektrik, su, hizmet alanı) görünür. Yapılar yola dönük yerleşir; **R** ile
  döndürülür.
- **Yol (Y):** basılı tutup sürükle. Shift ya da "Yol kaldır" seçeneğiyle siler.
- **Şebeke (N):** elektrik hattı ya da su borusu; basılı tutup sürükle. Shift ile kaldırır.
  Borular yer altındadır, su katmanında ve su aracında görünür.
- **Yık (X):** yapıya tıkla (harcananın yarısı iade edilir) ya da yolda sürükle.
- **Arazi (T):** yükselt, alçalt, düzleştir, yumuşat, ağaç dik/kes, zemin boya, denizde
  yeni ada. Her işlemin bedeli değişen hacimden hesaplanır.
- **Adalar (I):** keşfedilmemiş adaların arazi özeti ve keşif bedeli. Keşfedilen adaya
  yapı kurulabilir.
- Bir yapıya tıklayınca sağ panelde ayrıntılar çıkar: çalışma durumu, elektrik ve su,
  sakinler ya da personel, hizmet kapasitesi ve yükü, aylık para, yükseltme ve yıkım.

### Zaman, paneller ve görünümler

- Üst çubukta **tarih ve saat**, **hız** (duraklat, 1×, 2×, 3×), **para**, **nüfus**,
  **mutluluk** ve **altyapı** durumu. Varsayılan olarak bir oyun günü 1× hızda yaklaşık 5
  gerçek dakikadır (Ayarlar'dan 1, 2, 5, 10 dk). Bir pencere açıkken zaman durur
  (istatistik penceresi hariç); sekme arka plandan dönünce zaman sıçramaz.
- Paraya tıklayınca **Bütçe** (vergiler, ay sonu tahmini, geçen ayın raporu, işlemler),
  nüfusa ya da mutluluğa tıklayınca **Şehir** (nüfus, istihdam, mutluluk etkenleri ve ne
  yapılabileceği), altyapıya tıklayınca **Altyapı** (elektrik, su, hizmet kapsamı) açılır.
- **Bilgi katmanları (L):** elektrik, su, hizmet kapsamı, nüfus yoğunluğu, konut doluluğu,
  mutluluk. Her katmanın simgeli ve sayılı bir lejantı vardır. Hizmet alanı kuş uçuşu
  ölçülür; yolculuk süresi değildir.
- **Şehir istatistikleri (C):** Genel, Ekonomi, Enerji, Su, Hizmetler, Nüfus. Grafikler
  oyunun kaydettiği günlük değerlerden ve ay raporlarından çizilir; her grafiğin tablo
  görünümü vardır.

Sistemlerin nasıl hesaplandığı: [`docs/GAME_SYSTEMS.md`](docs/GAME_SYSTEMS.md).

### Kontroller

| Fare | |
| --- | --- |
| Sol tık | Seç · yerleştir · uygula |
| Sol sürükle | Kamerayı kaydır (yol, şebeke ve arazi araçlarında çizer) |
| Sağ tık | Aracı bırak, seçime dön |
| Sağ / orta sürükle | Her araçta kamerayı kaydır |
| Tekerlek | İmlecin olduğu yere yakınlaş / uzaklaş |
| Shift + sürükle (yol, şebeke) | Yolu, hattı ya da boruyu kaldır |

| Klavye | |
| --- | --- |
| W A S D / oklar | Kamerayı kaydır |
| Q / E | Kamerayı 90° döndür |
| + / − | Yakınlaş / uzaklaş |
| R | Yerleştirilen yapıyı döndür |
| Boşluk | Zamanı duraklat / sürdür |
| Shift + 1 · 2 · 3 | Oyun hızı 1× · 2× · 3× (Shift + 0 duraklatır) |
| B · 1–6 | İnşa menüsü · kategoriler |
| V · Y · N · X · T · I | Seç · Yol · Şebeke · Yık · Arazi · Adalar |
| L · C | Bilgi katmanları arasında geç · şehir istatistikleri |
| Esc | İptal · pencereyi kapat · oyun menüsü |
| Delete | Seçili yapıyı yık (ikinci basışta) |
| F · Home | Seçili yapıya git · başlangıç adasına dön |
| G · M · H | Izgara · mini harita · kontroller |
| Ctrl + S | Kaydet |

**Dokunmatik:** tek parmak kaydırır (yol, şebeke ve arazi araçlarında çizer), iki parmak
kıstırarak yakınlaştırır ve kaydırır. İnşada dokunulan yer önce önizlenir, "Kur" ile
onaylanır. Dar ekranda araç çubuğu alta iner, paneller alttan açılır.

## Kayıtlar

- Oyunlar tarayıcının **IndexedDB** deposunda tutulur (oyun verisi ve liste özeti tek
  işlemde yazılır; yarım kayıt oluşmaz). Ayarlar `localStorage`'dadır.
- Kayıt biçimi **sürüm 2**: dünya (yapılar, yollar, hatlar, borular), bütçe ve işlem
  defteri, kamera ile birlikte oyun zamanı ve hızı, haneler, vergiler, ayın birikimi, ay
  raporları, günlük istatistikler ve depolardaki su saklanır. Kayıt listesinde oyunun tarihi
  ve nüfusu görünür.
- **Aşama 1 (sürüm 1) kayıtları açılır:** şehir 01.01.2026'da boş nüfusla ve varsayılan
  vergilerle başlar. Daha yeni bir sürümün ya da bozuk bir dosyanın kaydı anlaşılır bir
  iletiyle reddedilir; hiçbir kayıt sessizce silinmez.
- Otomatik kayıt varsayılan olarak 2 dakikada bir (Ayarlar'dan 1/2/5/10 dk ya da kapalı).
  Sekme gizlenince ya da kapanırken de kaydedilir. Ctrl+S elle kaydeder.
- Kayıtlı oyunlar penceresinden kayıt **JSON dosyası olarak dışa aktarılır** ve geri
  **içe aktarılır**. Tarayıcı verisi silinirse kayıtlar da silinir; önemli oyunları dosyaya
  aktarmak iyi olur.
- Gizli pencere gibi IndexedDB'nin kullanılamadığı durumlarda kayıtlar yalnızca bellekte
  tutulur ve arayüz bunu açıkça yazar.

## Sürüm durumu: Aşama 2 (0.2.0)

### Aşama 2 — Yaşayan şehir

- **Zaman:** gerçek takvim, sabit 10 dakikalık simülasyon adımı, duraklat/1×/2×/3×,
  ayarlanabilir gün uzunluğu; gün, ay başı ve ay sonu olayları.
- **Nüfus:** hane hane taşınma (aile, genç yetişkin, öğrenci, emekli), konut kapasitesi
  asla aşılmaz; eğitim düzeyi ve yaş grupları; mutsuz haneler zamanla ayrılır.
- **İstihdam:** çalışanlar aynı adadaki, çalışan en yakın iş yerine yerleşir; personel oranı
  hizmet kapasitesini etkiler.
- **Mutluluk:** 11 etkenin ağırlıklı ortalaması, yavaş değişir, nedeni açıklanır; nüfus
  yokken "—" yazılır.
- **Ekonomi:** konut ve ticari vergi, bakım/üretim/işletme giderleri, saatlik birikim, ay
  sonu hesabı ve raporu, tahmin, düşük bütçe uyarısı; hiçbir yapı otomatik silinmez.
- **Elektrik ve su:** hatlar ve borular, bağlı bileşenler, bitişik yapıların iletimi,
  öncelikli kesinti; su pompası, arıtma, depo; elektrik–su bağı.
- **Hizmetler:** sağlık, eğitim (ilkokul, lise, üniversite), güvenlik, itfaiye, sosyal ve
  kültür, atık; yarıçap, kapasite ve personelle kapsam.
- **Görünümler:** 6 bilgi katmanı, 6 sekmeli şehir istatistikleri, Bütçe/Şehir/Altyapı
  panelleri. Panellerde yalnızca simülasyonun kullandığı değerler gösterilir.
- **Kayıt sürümü 2**, sürüm 1 uyumluluğu; birim, uçtan uca ve yerleşim testleri.

### Aşama 1 — Korunanlar

- Tohumdan üretilen takımadalar: 3 harita boyutu, 4 ada iklimi (ılıman, tropik, dağlık,
  kurak), her adanın gerçek arazisinden hesaplanan özeti ve keşif bedeli.
- İzometrik 3B görünüm: kaydırma (atalet ile), imlece yakınlaşma, 90° döndürme, mini
  harita, başlangıca dön, bütün takımada görünümü.
- 6 kategoride 43 yapı (Aşama 2'de su pompası eklendi); her birinin kendi kodla üretilmiş
  modeli, 15'inin yükseltmesi var. Yer şartları: kara, kıyı (iskele/liman önünde derin su
  ister, sığ kıyıyı doldurur), kumsal (plaj).
- Yol çizme/kaldırma (kavşaklar, kaldırım ve şerit çizgileri), yol bağlantısı denetimi.
- Arazi araçları ve denizde yeni ada oluşturma; yapı ve yolların altı korunur.
- Bütçe ve işlem defteri; zorluk seviyeleri; sınırsız bütçe modu.
- Kayıt sistemi: otomatik/elle kayıt, kopya olarak kaydetme, yeniden adlandırma, silme,
  dosyaya aktarma ve dosyadan alma; çıkışta kaydedilmemiş değişiklik uyarısı.
- Türkçe arayüz: ana menü, yeni oyun, kayıtlar, ayarlar, kontroller penceresi; masaüstü,
  tablet ve telefon yerleşimleri; dokunmatik kontroller.

### Henüz olmayanlar

Bunlar oyunda **yoktur**; arayüz de varmış gibi göstermez:

- **Feribot hatları, köprüler**, toplu taşıma, araç ve yaya trafiği, yolculuklar (Aşama 3).
  İskele, liman, istasyon ve havalimanı iş yeri olarak çalışır, bakım öder, elektrik ve su
  tüketir; yolcu ya da yük taşımaz. Uzaklıklar kuş uçuşudur.
- **Hava durumu, gece-gündüz**, afetler, olaylar, görevler, başarımlar (Aşama 4). Denizdeki
  bulut gölgeleri yalnızca görsel bir ayrıntıdır, hava sistemi değildir.
- **Ses ve müzik** (Aşama 4; kodla üretilecek).
- Yaşlanma, doğum ve ölüm; kredi alma; geri al / yinele.

Ayrıntılı liste: [`docs/TODO.md`](docs/TODO.md).

## Klasör yapısı

```
src/
  game/         saf oyun mantığı (DOM yok): dünya üretimi, katalog, kurallar, ekonomi, kayıt biçimi
    sim/        şehir simülasyonu: zaman, nüfus, istihdam, mutluluk, ekonomi, elektrik, su,
                hizmetler, bilgi katmanları (her biri ayrı bir sistem, olaylarla haberleşir)
  engine/       three.js çizim motoru: arazi, deniz, ağaç, yol, yapı, hat/boru, bilgi katmanı, kamera
  session/      oyun ile motoru bağlayan oturum, araçlar, Web Worker'da harita üretimi
  input/        fare, dokunmatik ve tekerlek girdisi
  persistence/  IndexedDB kayıtları, ayarlar
  store/        arayüz durumu (Zustand)
  ui/           React arayüzü: menü, HUD, paneller, istatistikler, pencereler, mini harita
  styles/       tek CSS dosyası (sistem yazı tipleri)
tests/          birim testleri ve isteğe bağlı ölçüm
e2e/            uçtan uca testler
docs/           mimari, oyun sistemleri, yol haritası, sürüm notları, açık işler
```

Ayrıntılar: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) ·
[`docs/GAME_SYSTEMS.md`](docs/GAME_SYSTEMS.md) · [`docs/ROADMAP.md`](docs/ROADMAP.md) ·
[`docs/CHANGELOG.md`](docs/CHANGELOG.md) · [`docs/TODO.md`](docs/TODO.md)
