# ADA — Yaşayan Takımadalar

Tarayıcıda çalışan, izometrik 2.5B bir ada ve şehir kurma oyunu. Rastgele üretilen bir
takımadada başlangıç adasına yerleşir, yollar çizer, yapılar kurar, araziyi düzenler ve
bütçen yettikçe yeni adaları keşfedersin. **Aşama 2'den beri şehir yaşar:** zaman akar,
elektriği ve suyu olan konutlara haneler taşınır, sakinler işe girer, vergi öder, hizmet
ister; mutluluk, gelir ve giderler gerçek durumdan hesaplanır. **Aşama 3'ten beri şehir
bağlıdır:** işe, okula ve hizmetlere yol üzerinden gidilir; beş yol türü, üç köprü türü,
trafik, otobüs ve feribot hatları vardır; yollarda simülasyonun saydığı araçlar dolaşır.

**Bütün görseller kodla üretilir.** Hazır görsel, doku, model, sprite, font ya da ses dosyası
yoktur: adalar gürültü fonksiyonlarıyla, yapılar kod içindeki küçük bir model kitiyle, deniz
ve gökyüzü gölgelendiricilerle, elektrik direkleri, köprüler ve taşıtlar geometriyle, logo
ve simgeler SVG yollarıyla çizilir. Oyun çalışırken hiçbir dış adrese istek yapmaz; analitik ya da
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
| `npm run test` | Birim testleri (Vitest; dünya, kurallar, kayıt, zaman, nüfus, ekonomi, şebekeler, hizmetler, katmanlar, yol ağı, trafik, otobüs, feribot, araçlar) |
| `npm run test:e2e` | Uçtan uca testler (Playwright: duman, yaşayan şehir, ulaşım senaryosu ve yerleşim; masaüstü ve telefon); önce `npm run build` |
| `npm run bench` | İsteğe bağlı ölçüm: üç boyutta kentte saat başı simülasyon adımının ve gün sonunun süresi |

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
4. **Yol (Y):** konutları, iş yerlerini ve hizmet yapılarını yolla bağla. Yolu olmayan evden
   kimse işe gidemez, hizmet de ona ulaşamaz (yapı ayrıntısında "Yol bağlantısı" yazar).
5. **Zaman akarken** (2× ve 3× hızlandırır) haneler taşınır, çalışanlar yolla en kısa sürede
   ulaştıkları iş yerlerine yerleşir (en çok 60 dk). Hastane, okul, polis, itfaiye ve park gibi
   hizmetler yol üzerinden, yarıçaplarından gelen süre sınırı içinde ulaştıkları konutlara
   hizmet verir. Sabah ve akşam yollarda trafik oluşur.
6. **Toplu taşıma:** otobüs durakları kur ve **Hat (O)** aracıyla durakları sırayla seçerek
   otobüs hattı aç; kıyıya feribot terminalleri kurup adalar arasında feribot hattı aç.
7. **Ay sonu:** biriken vergi geliri ve giderler (bakım, üretim, işletme, yol ve köprü bakımı,
   hat/boru, otobüs ve feribot işletmesi; bilet gelirleri) kasaya işlenir; Bütçe panelinde
   rapor ve bir sonraki ayın tahmini görünür.

### Araçlar

- **İnşa (B):** kategoriden yapı seç, haritada yerini göster. İmleç kutusu maliyeti,
  hafriyat/dolgu bedelini, kesilecek ağaçları, yol bağlantısını ve kurulamıyorsa nedenini
  söyler. Menüde her yapının bakımı, çalışma şartı ve simülasyonun kullandığı değerleri
  (kapasite, elektrik, su, hizmet alanı) görünür. Yapılar yola dönük yerleşir; **R** ile
  döndürülür.
- **Yol (Y):** yol türünü seç (yerel yol, şehir yolu, ana arter, geniş bulvar, otoyol) ve basılı
  tutup sürükle; var olan yolun üstünden sürüklemek türünü değiştirir. **Köprü** kipinde köprü
  türünü (kiriş, kemer, asma) seç ve kıyıdan karşı kıyıya düz sürükle; üstündeki yol seçili
  yol türündedir. Shift ya da "Yol kaldır" seçeneğiyle siler; ağ bölünecekse önizleme kopacak
  yapıları söyler.
- **Hat (O):** otobüs ya da feribot hattı. Durakları (otobüs durağı, feribot terminali) sırayla
  seç; feribotta denize tıklayarak ara nokta ekle. Önizleme tur süresini, araç sayısını ve
  sorunları söyler; hat ad, sefer aralığı ve düzenle (gidiş-dönüş ya da halka) kurulur.
- **Şebeke (N):** elektrik hattı ya da su borusu; basılı tutup sürükle. Shift ile kaldırır.
  Borular yer altındadır, su katmanında ve su aracında görünür.
- **Yık (X):** yapıya tıkla (harcananın yarısı iade edilir) ya da yolda sürükle.
- **Arazi (T):** yükselt, alçalt, düzleştir, yumuşat, ağaç dik/kes, zemin boya, denizde
  yeni ada. Her işlemin bedeli değişen hacimden hesaplanır.
- **Adalar (I):** keşfedilmemiş adaların arazi özeti ve keşif bedeli. Keşfedilen adaya
  yapı kurulabilir.
- Bir yapıya tıklayınca sağ panelde ayrıntılar çıkar: çalışma durumu, yol bağlantısı, elektrik
  ve su, sakinler ya da personel, hizmet kapasitesi, yükü ve ulaştığı konutlar, aylık para,
  yükseltme ve yıkım. Bir yola tıklayınca o saatin trafiği, bir hatta tıklayınca hattın
  ayrıntısı çıkar.

### Zaman, paneller ve görünümler

- Üst çubukta **tarih ve saat**, **hız** (duraklat, 1×, 2×, 3×), **para**, **nüfus**,
  **mutluluk**, **altyapı** ve **ulaşım** (ortalama yolculuk süresi) durumu. Varsayılan olarak bir oyun günü 1× hızda yaklaşık 5
  gerçek dakikadır (Ayarlar'dan 1, 2, 5, 10 dk). Bir pencere açıkken zaman durur
  (istatistik penceresi hariç); sekme arka plandan dönünce zaman sıçramaz.
- Paraya tıklayınca **Bütçe** (vergiler, ay sonu tahmini, geçen ayın raporu, işlemler),
  nüfusa ya da mutluluğa tıklayınca **Şehir** (nüfus, istihdam, mutluluk etkenleri ve ne
  yapılabileceği), altyapıya tıklayınca **Altyapı** (elektrik, su, hizmet kapsamı), ulaşıma
  tıklayınca **Ulaşım** (bugünkü yolculuklar, biçimlere göre dağılım, yoldaki araçlar, hatlar,
  bilet ücretleri, yeni hat) açılır.
- **Bilgi katmanları (L):** şehir (elektrik, su, hizmet kapsamı, nüfus yoğunluğu, konut
  doluluğu, mutluluk) ve ulaşım (yol ağı, yol bağlantıları, trafik yoğunluğu, yol
  erişilebilirliği, otobüs hatları, feribot hatları, hizmet erişim süreleri). Her katmanın
  simgeli ve sayılı bir lejantı vardır.
- **Şehir istatistikleri (C):** Genel, Ekonomi, Enerji, Su, Hizmetler, Nüfus, Ulaşım. Grafikler
  oyunun kaydettiği günlük değerlerden ve ay raporlarından çizilir; her grafiğin tablo
  görünümü vardır.
- Gece ve gündüz yalnızca görünümdür (gece pencereler ve farlar yanar); Ayarlar'dan gece-gündüz
  ve araçlar kapatılabilir, simülasyon değişmez.

Sistemlerin nasıl hesaplandığı: [`docs/GAME_SYSTEMS.md`](docs/GAME_SYSTEMS.md) ·
ulaşım: [`docs/TRANSPORT_SYSTEM.md`](docs/TRANSPORT_SYSTEM.md).

### Kontroller

| Fare | |
| --- | --- |
| Sol tık | Seç · yerleştir · uygula |
| Sol sürükle | Kamerayı kaydır (yol, şebeke ve arazi araçlarında çizer) |
| Sağ tık | Aracı bırak, seçime dön |
| Sağ / orta sürükle | Her araçta kamerayı kaydır |
| Tekerlek | İmlecin olduğu yere yakınlaş / uzaklaş |
| Shift + sürükle (yol, şebeke) | Yolu, hattı ya da boruyu kaldır |
| Sağ tık (hat aracı) | Son durağı ya da ara noktayı geri al |

| Klavye | |
| --- | --- |
| W A S D / oklar | Kamerayı kaydır |
| Q / E | Kamerayı 90° döndür |
| + / − | Yakınlaş / uzaklaş |
| R | Yerleştirilen yapıyı döndür |
| Boşluk | Zamanı duraklat / sürdür |
| Shift + 1 · 2 · 3 | Oyun hızı 1× · 2× · 3× (Shift + 0 duraklatır) |
| B · 1–6 | İnşa menüsü · kategoriler |
| V · Y · O · N · X · T · I | Seç · Yol · Hat · Şebeke · Yık · Arazi · Adalar |
| L · C | Bilgi katmanları arasında geç · şehir istatistikleri |
| Esc | İptal · pencereyi kapat · oyun menüsü |
| Delete | Seçili yapıyı yık (ikinci basışta) |
| F · Home | Seçili yapıya git · başlangıç adasına dön |
| G · M · H | Izgara · mini harita · kontroller |
| Ctrl + S | Kaydet |

**Dokunmatik:** tek parmak kaydırır (yol, şebeke ve arazi araçlarında çizer), iki parmak
kıstırarak yakınlaştırır ve kaydırır. İnşada dokunulan yer önce önizlenir, "Kur" ile
onaylanır. Dar ekranda araç çubuğu alta iner, paneller alttan açılır; ayrıntı paneli üstündeki
tutamaçla başlığına kadar küçülür (harita ve açık katmanın lejantı görünür). "Haritada göster"
düğmeleri (hizmet erişimi, trafik katmanı) paneli kendiliğinden küçültür.

## Kayıtlar

- Oyunlar tarayıcının **IndexedDB** deposunda tutulur (oyun verisi ve liste özeti tek
  işlemde yazılır; yarım kayıt oluşmaz). Ayarlar `localStorage`'dadır.
- Kayıt biçimi **sürüm 3**: dünya (yapılar, yol türleri, köprüler, elektrik hatları, borular),
  bütçe ve işlem defteri, kamera ile birlikte oyun zamanı ve hızı, haneler, vergiler, ayın
  birikimi, ay raporları, günlük istatistikler, depolardaki su, otobüs ve feribot hatları,
  bilet ücretleri, tıkanıklık çarpanları ve 30 günlük trafik geçmişi saklanır. Kayıt
  listesinde oyunun tarihi ve nüfusu görünür. Alan alan: [`docs/SAVE_FORMAT.md`](docs/SAVE_FORMAT.md).
- **Aşama 1 ve 2 (sürüm 1–2) kayıtları açılır:** bütün yollar şehir yolu olur, köprü ve hat
  yoktur; sürüm 1'de şehir 01.01.2026'da boş nüfusla başlar. Eski kayıt açılınca oyun yeni
  kuralı (işe ve hizmete yoldan gidilir) bir kez söyler. Daha yeni bir sürümün ya da bozuk bir
  dosyanın kaydı anlaşılır bir iletiyle reddedilir; hiçbir kayıt sessizce silinmez.
- Otomatik kayıt varsayılan olarak 2 dakikada bir (Ayarlar'dan 1/2/5/10 dk ya da kapalı).
  Sekme gizlenince ya da kapanırken de kaydedilir. Ctrl+S elle kaydeder.
- Kayıtlı oyunlar penceresinden kayıt **JSON dosyası olarak dışa aktarılır** ve geri
  **içe aktarılır**. Tarayıcı verisi silinirse kayıtlar da silinir; önemli oyunları dosyaya
  aktarmak iyi olur.
- Gizli pencere gibi IndexedDB'nin kullanılamadığı durumlarda kayıtlar yalnızca bellekte
  tutulur ve arayüz bunu açıkça yazar.

## Sürüm durumu: Aşama 3 (0.3.0)

### Aşama 3 — Ulaşım, trafik ve bağlantılı şehirler

- **Yol ağı:** beş yol türü (hız, şerit, kapasite, bedel ve bakımı farklı), tür değiştirme,
  kiriş/kemer/asma köprüler; yol karelerinden türetilen kavşak ve kesim grafiği, yapıların yol
  giriş noktaları.
- **Rota bulma:** süre modelleri (otomobil, otobüs, yürüme), A*, hedefe köklü Dijkstra ağaçları
  ve önbellek.
- **Yolla erişim:** iş ve hizmet kuş uçuşu değil, yol üzerinden dakikayla; yolu olmayan yapı
  hiçbir yere ulaşmaz ("ışınlanma" yok).
- **Trafik:** iş, okul, hastane, alışveriş, eğlence, turist, ticari ve hizmet yolculukları;
  yürüme, otomobil, taksi ve toplu taşıma seçimi; çok yollu atama, BPR gecikmesi, gün sonu
  tıkanıklık çarpanları, 30 günlük geçmiş.
- **Otobüs ve feribot:** duraklar ve terminaller, hat aracı, sefer aralığı ve saatleri, araç
  sayısı, kapasite, kalabalık, bilet geliri ve işletme gideri; feribotla adalar arası yolculuk,
  ara noktalar, köprü altı yüksekliği.
- **Görünüm:** yol türlerine göre genişlik, şerit, kaldırım ve kavşaklar; köprü modelleri;
  simülasyonun akımlarından doğan araçlar, duraklarda duran otobüsler, yanaşan feribotlar;
  gece-gündüz ışığı ve farlar (yalnızca görünüm).
- **Arayüz:** Ulaşım göstergesi ve paneli, yol ve hat ayrıntıları, yedi ulaşım bilgi katmanı,
  istatistiklerde Ulaşım sekmesi.
- **Kayıt sürümü 3**, sürüm 1–2 uyumluluğu; ulaşım birim testleri, 19 adımlı uçtan uca ulaşım
  senaryosu (masaüstü ve telefon), genişletilmiş yerleşim testi.

### Aşama 2 — Yaşayan şehir (korunanlar)

- **Zaman:** gerçek takvim, sabit 10 dakikalık simülasyon adımı, duraklat/1×/2×/3×,
  ayarlanabilir gün uzunluğu; gün, ay başı ve ay sonu olayları.
- **Nüfus:** hane hane taşınma (aile, genç yetişkin, öğrenci, emekli), konut kapasitesi
  asla aşılmaz; eğitim düzeyi ve yaş grupları; mutsuz haneler zamanla ayrılır.
- **İstihdam:** çalışanlar çalışır durumdaki iş yerlerine yerleşir (Aşama 3'ten beri yolla en
  kısa sürede ulaştıkları); personel oranı hizmet kapasitesini etkiler.
- **Mutluluk:** 11 etkenin ağırlıklı ortalaması, yavaş değişir, nedeni açıklanır; nüfus
  yokken "—" yazılır.
- **Ekonomi:** konut ve ticari vergi, bakım/üretim/işletme giderleri, saatlik birikim, ay
  sonu hesabı ve raporu, tahmin, düşük bütçe uyarısı; hiçbir yapı otomatik silinmez.
- **Elektrik ve su:** hatlar ve borular, bağlı bileşenler, bitişik yapıların iletimi,
  öncelikli kesinti; su pompası, arıtma, depo; elektrik–su bağı.
- **Hizmetler:** sağlık, eğitim (ilkokul, lise, üniversite), güvenlik, itfaiye, sosyal ve
  kültür, atık; kapasite ve personelle kapsam (Aşama 3'ten beri yol süresiyle).
- **Görünümler:** 6 şehir bilgi katmanı, şehir istatistikleri, Bütçe/Şehir/Altyapı panelleri.
  Panellerde yalnızca simülasyonun kullandığı değerler gösterilir.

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

- **Tramvay, metro, banliyö treni, hızlı tren, hava yolu** (Aşama 4). Liman, tren istasyonu,
  metro istasyonu ve havalimanı iş yeri olarak çalışır, bakım öder, elektrik ve su tüketir;
  yolcu ya da yük taşımaz.
- **Trafik ışıkları**, kavşak optimizasyonu, otoyol rampaları, taksi filosu (Aşama 5); yük ve
  lojistik ekonomisi (Aşama 6).
- **Hava durumu**, afetler, olaylar, görevler, başarımlar, **ses ve müzik** (Aşama 7). Denizdeki
  bulut gölgeleri yalnızca görsel bir ayrıntıdır, hava sistemi değildir; gece-gündüz yalnızca
  ışıktır.
- Online paylaşım ve çok oyunculu mod (Aşama 8).
- Yaşlanma, doğum ve ölüm; kredi alma; geri al / yinele.

Sıralı yol haritası: [`docs/ROADMAP.md`](docs/ROADMAP.md) · ayrıntılı liste: [`docs/TODO.md`](docs/TODO.md).

## Klasör yapısı

```
src/
  game/         saf oyun mantığı (DOM yok): dünya üretimi, katalog, kurallar, ekonomi, kayıt biçimi
    sim/        şehir simülasyonu: zaman, nüfus, istihdam, mutluluk, ekonomi, elektrik, su,
                hizmetler, trafik, toplu taşıma, bilgi katmanları (her biri ayrı bir sistem)
    transport/  yol grafiği, giriş noktaları, rota bulma, erişilebilirlik, hatlar, deniz yolu
  engine/       three.js çizim motoru: arazi, deniz, ağaç, yol ve köprü, yapı, hat/boru, taşıtlar,
                gece-gündüz, bilgi katmanı, kamera
  session/      oyun ile motoru bağlayan oturum, araçlar, Web Worker'da harita üretimi
  input/        fare, dokunmatik ve tekerlek girdisi
  persistence/  IndexedDB kayıtları, ayarlar
  store/        arayüz durumu (Zustand)
  ui/           React arayüzü: menü, HUD, paneller, istatistikler, pencereler, mini harita
  styles/       tek CSS dosyası (sistem yazı tipleri)
tests/          birim testleri ve isteğe bağlı ölçüm
e2e/            uçtan uca testler
docs/           mimari, oyun sistemleri, ulaşım sistemi, kayıt biçimi, yol haritası, sürüm notları, açık işler
```

Ayrıntılar: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) ·
[`docs/GAME_SYSTEMS.md`](docs/GAME_SYSTEMS.md) · [`docs/TRANSPORT_SYSTEM.md`](docs/TRANSPORT_SYSTEM.md) ·
[`docs/SAVE_FORMAT.md`](docs/SAVE_FORMAT.md) · [`docs/ROADMAP.md`](docs/ROADMAP.md) ·
[`docs/CHANGELOG.md`](docs/CHANGELOG.md) · [`docs/TODO.md`](docs/TODO.md)
