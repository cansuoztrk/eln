# ADA — Sürüm notları

## 0.4.0 — Aşama 4: Raylı sistemler, metro, tren ve havacılık (2026-12-17)

Ayrıntılar: [`RAIL_AND_AVIATION_SYSTEM.md`](RAIL_AND_AVIATION_SYSTEM.md) · ortak durak ağı ve trafik:
[`TRANSPORT_SYSTEM.md`](TRANSPORT_SYSTEM.md) · kayıt biçimi: [`SAVE_FORMAT.md`](SAVE_FORMAT.md)

### Eklenenler

- **Ray ağı:** yedi ray türü (tramvay hattı, tek hatlı tramvay, metro tüneli, banliyö demiryolu,
  hızlı tren yolu, taksi yolu, pist); sekiz yönlü bağlantı, türe göre viraj ve eğim sınırı, tampon
  uçlar. Tramvay yolla aynı karede (sokak tramvayı) durur, demiryolu yolun üstünden viyadükle geçer,
  su yalnızca gerçek bir ray köprüsüyle aşılır, metro tüneli yer altında kendi katmanındadır. Ray
  aracında "Döşe" / "Kaldır" (kaldırmada bedelin yarısı iade edilir; fareyle Shift geçici kaldırma).
- **Yönlü rota ve hız profili** (`RailNetwork`): trenler yalnızca ileri gider; süre aracın ivmesi,
  freni ve her düğümün hız sınırıyla hesaplanır (kuş uçuşu kullanılmaz); peron trenin boyunu ister.
- **Dört raylı tür:** tramvay, metro, banliyö ve hızlı tren; dört raylı araç (kapasite, hız, ivme,
  bedel, günlük gider, km başına elektrik, depo yeri katalogda). İstasyonlar ve duraklar saatlik
  kapasite ve aktarma süresiyle; metro girişi en yakın metro istasyonuna bağlanıp yürüme alanını
  genişletir; dünkü biniş + iniş kapasiteyi aşarsa istasyonda bekleme cezası artar ve bildirim
  çıkar. Tramvay, metro ve tren depoları ortak yer havuzudur; depo olmadan hat çalışmaz.
- **Raylı hat:** gidiş-dönüş ya da halka, 2–24 durak; araçlar hat kurulurken satın alınır (taslak
  iki araçla açılır, bedel önizlemede), kurulu hatta eklenir ya da yarı fiyatına satılır. Gereken ve
  çalışan araç, etkin sefer aralığı, tek hatlı kesimde karşılıklı bekleme, durak yakınlığı ve depo
  uyarıları hat ayrıntısında yazar.
- **Sefer saatleri ve gece seferi** bütün hatlarda (otobüs, feribot, raylı hatlar, uçuşlar): ilk ve son
  sefer saati, isteğe bağlı gece aralığı; gece kapasitesi ve gideri ayrı hesaplanır.
- **Hat düzenleyicisi** (otobüs, feribot ve raylı hatlar): durak sona, iki durağın arasına ya da
  gidiş-dönüş hattının başına eklenir; satırın tutamağından sürükleyerek (fare ya da parmak) ya da
  oklarla yeniden sıralanır, çıkarılır; "Yönü çevir" durakları ters sıraya koyar; hattın adı ve sekiz
  renkten biri seçilir (uçuş hattında da). Değişiklik kurulu hatta yazılmadan önce hat yeniden
  çözülür; raylı hatta tren ara durakta geri dönemediği için düz bir hatta durakları karıştıran sıra
  nedeni yazılarak reddedilir. Feribotun ara deniz noktaları, iki ucu aynı kalan bacakta korunur.
- **Havacılık:** pist, taksi yolları, yolcu terminali, apron park yeri ve kontrol kulesi birlikte bir
  havalimanı kompleksi olur (Aşama 3'ün havalimanı "Bölgesel havalimanı" adıyla kendi pistli tek
  başına bir komplekstir). Üç uçak türü, yedi harita dışı varış; uçuş hattı iki havalimanı arasında
  ya da harita dışına çalışır. Süre taksi, kalkış koşusu, uçuş ve iniş yollarından gelir; günün
  tarifesi pist kuyruğuyla oynatılır (gecikme sonraki seferlere yayılır). Uçuş talebi konut, otel ve
  iş yerlerinden; havalimanı ayrıntısında kalkış/varış panosu.
- **Çok türlü yolculuk:** her yolculuk amacı üç tercih profiline bölünür (zamanı değerli, tutumlu,
  rahatına düşkün); her profil beklemeyi, yürümeyi, aktarmayı, kalabalığı, konforu, güvenilirliği ve
  ücreti farklı tartar. Durak ağı bütün hat türlerini birlikte taşır (otobüsten metroya, oradan
  banliyöye); her binişte bilet ödenir. Aktarma merkezleri, yolculuğun ana türü, aktarmalı ve çok
  türlü pay.
- **Ekonomi:** tür başına bilet geliri, işletme gideri, çekiş elektriği ve altyapı bakımı (tramvay,
  metro, demiryolu, havalimanı); uçuş işletmesi (uçak başına günlük gider ve uçulan km gideri);
  havalimanı yolcu geliri. Araç ve uçak alımları son işlemlere hattın adıyla yazılır.
- **Arayüz:** İnşa menüsünde Tramvay, Metro, Demiryolu ve Havalimanı kategorileri (12 yeni yapı ve
  ray kartları; kısayollar 7, 8, 9, 0); metro seçilince kendiliğinden açılan yer altı görünümü; hat
  aracında altı hat türü, araç sayısı ve sefer saatleri; istasyon, giriş, depo, havalimanı ve aktarma
  merkezi ayrıntıları; Ulaşım panelinde "Ulaşım biçimine göre" ve Aktarma bölümleri; istatistiklerin
  Ulaşım sekmesinde Tramvay, Metro, Banliyö, Hızlı tren, Hava ulaşımı, Aktarma merkezleri ve Toplam
  yolculuk görünümleri; sekiz yeni bilgi katmanı (Tramvay ağı, Metro ağı, Yer altı görünümü, Banliyö
  ağı, Hızlı tren ağı, Havalimanı ve uçuş rotaları, Yolcu yoğunluğu, Aktarma merkezleri; toplam 21).
- **Görünüm:** raylar, traversler, katener, viyadük ve ray köprüleri, pist ve taksi yolu işaretleri ve
  gece ışıkları; istasyon, depo, giriş, terminal, park yeri ve kule modelleri; tramvay, metro,
  banliyö ve hızlı tren vagonları ve üç uçak modeli. Görsel trenler hattın hız profilini izler
  (hızlanır, virajda yavaşlar, istasyonda durur); uçaklar günün tarifesini ağır çekimde oynatır
  (itme, taksi, sıra, kalkış koşusu, tırmanış, yaklaşma, iniş). Hepsi kodla üretilir; Ayarlar'daki
  "Araçlar" kapatılınca çizilmez (simülasyon değişmez).
- **Kayıt sürümü 4:** raylar ve tüneller, hatların araç sayısı, sefer saatleri ve gece aralığı, uçuş
  hattının uçak türü ve varışı, istasyon kalabalığı ve günleri, son günün uçuşları, yeni hesap kalemleri.
- **Testler:** `rail`, `trains`, `line-schedule`, `multimodal`, `air`, `air-lines`, `air-ui`,
  `air-fleet`, `transit-stats`, `network-layers`, `transport-economy`, `save-v4`, `save-phase4`
  (gerçek Aşama 3 kaydıyla), `release`, `line-editor`, `determinism` (hızlandırmaların sonucu değiştirmediğini
  bit düzeyinde denetler), `sort`; raylı ve hava ulaşımlı ölçüm kentleri (`npm run
  bench`); 29 adımlı uçtan uca senaryo (`e2e/rail.spec.ts`) ve hat düzenleyicisi senaryosu
  (`e2e/line-editor.spec.ts`) masaüstünde fareyle ve telefonda dokunmayla; yerleşim testi 360×740'ta
  ve 21 katmanla.

### Değişenler

- **Yolcu tercih profilleri (4.7):** her yolculuk amacı üç profile bölünür ("Zamanı değerli",
  "Tutumlu", "Rahatına düşkün"; paylar `balance.ts` → `TRAVELERS`). Her profil beklemeyi,
  yürümeyi, aktarmayı, kalabalığı, konforu, güvenilirliği ve ücreti (kendi zaman değeriyle)
  farklı tartar. Ulaşım biçimini ve hat güzergâhını kendi genelleştirilmiş maliyetine göre seçer;
  herkes en hızlı yolu seçmez. Araba gideri ve taksi ücreti artık ₺ olarak hesaplanıp profilin
  zaman değerine bölünür (önceden sabit bir dakika karşılığıydı).
- Bu yüzden `tests/fixtures/determinism.json` bilerek yeniden üretildi (2026-12-08). Test
  kentlerinde nüfus, iş ve mutluluk değişmedi. Değişenler: ulaşım biçimi dağılımı, hat yükleri,
  ücret geliri ve kayıt. Örneğin otobüslü test kentinde 3. gün toplu taşıma 78,7 → 68,6,
  araba 2.386 → 2.415 yolculuk.
- Günlük hat geçmişi: raylı hatların yolcuları önceden feribot sütununa yazılıyordu. Artık her
  ulaşım biçiminin kendi sütunu var (tramvay, metro, banliyö, hızlı tren, uçuş yolcusu); günün
  aktarma sayısı da yazılır.
- **Havalimanı yolcu gelirleri (4.8):** şehirdeki bir havalimanından kalkan ya da oraya inen her
  uçak yolcusu terminalde `AIR.passengerSpend` (1,5 ₺) harcar; gün sonunda kasaya işlenir. İki ucu
  da şehirde olan uçuşun yolcusu iki havalimanında sayılır, harita dışındaki uç sayılmaz.
  Havalimanı olan şehirlerde kasa bu kadar artar; olmayanlarda hiçbir şey değişmez.
- Raylı ve hava ulaşımının giderleri türlere bölündü (4.8): çekiş elektriği hat türüne göre,
  altyapı bakımı ray ailesine göre (tramvay, metro, demiryolu, havalimanı). Toplam değişmedi
  (`tests/transport-economy.test.ts`). Geliştirme sürümündeki ortak ray bakımı ve çekiş elektriği
  kalemleri artık işlenmez; eski ayların raporunda durur.
- Yardım penceresi Aşama 4'ü anlatır (ray aracı, hat aracında istasyon ve havalimanı; yapılanlar
  listesindeki ray, uçak, varış ve profil sayıları katalogdan gelir); Ayarlar'daki "Araçlar"
  açıklaması trenleri ve uçakları da sayar.
- Ana menünün alt satırı Aşama 3 boyunca "Aşama 2 · sürüm 0.2" yazıyordu; artık sürümü tek yerden
  okur (`src/ui/menu/release.ts`; `package.json` ile eşliğini `tests/release.test.ts` denetler).
- Aşama 3'te yalnızca iş yeri olarak çalışan tren istasyonu, metro istasyonu ve havalimanı artık
  gerçek istasyon ve havalimanıdır (çalışanları ve bakımı sürer).
- Telefonda yapı yerleştirme onayı (Döndür, Kur, İptal) açık bilgi katmanının lejantının altında
  kalıyordu: metro istasyonu seçilince açılan yer altı görünümünde istasyon döndürülemiyor ve
  kurulamıyordu (uçtan uca telefon senaryosu buldu). Onay çubuğu artık alttaki yığının en alt
  öğesidir; lejant ve ayrıntı paneli onun üstüne dizilir. Geniş dokunmatik ekranda da lejantın
  üstünde durur.

### Performans ve boyut

- `npm run bench` (Node 22, 2026-12-17), 72.000 kişilik raylı ve hava ulaşımlı kent: olağan saat
  ortanca 21,3 ms, en kötü 30,4 ms; gün sonu 116,2 / 147,3 ms (aynı nüfuslu yol kenti 67,7 / 72,9 ms).
  Gün sonunun hızlandırılması (önbelleklerin ayrı ayrı geçersiz kılınması, yürüme önbelleği, sıralama)
  aynı makinede 2026-12-09'da 188,8 / 200,9 ms'yi 132,5 / 134,9 ms'ye indirdi; sonuç bit düzeyinde aynı
  (`determinism` testi).
  Simülasyon ana iş parçacığında kaldı (ayrıntı `GAME_SYSTEMS.md` → Performans).
- Paket parçalara bölündü (oyun, three.js, React, ortak pencere parçası; istatistik, yardım, yeni
  oyun, ayarlar ve kayıtlar istenince yüklenir): ilk yüklemede indirilen JavaScript 1.586 kB (gzip
  471 kB; Aşama 3'te tek paket 1.366 kB / gzip 398 kB). En büyük parça oyunun kendi kodu, 571 kB;
  hiçbir parça Vite'ın 1.200 kB uyarı sınırına yaklaşmıyor. Harita üretimi işçisi 258 kB, CSS 44,8 kB
  (gzip 9,8 kB).

### Uyumluluk

- Sürüm 1, 2 ve 3 kayıtları ve dışa aktarma dosyaları açılır. Sürüm 3 (Aşama 3) kaydı yollarını,
  otobüs ve feribot hatlarını olduğu gibi açar; sefer saatleri 06.00–23.00 ve gece seferi kapalı
  varsayılır; tren istasyonu, metro istasyonu ve havalimanı gerçek istasyon ve havalimanı olur. Eski
  bir kayıt açılınca oyun bunu bir kez söyler; kayıt, kaydedilince sürüm 4 olarak yazılır. Hiçbir
  kayıt sessizce silinmez.

## 0.3.0 — Aşama 3: Ulaşım, trafik ve bağlantılı şehirler (2026-12-03)

Ayrıntılar: [`TRANSPORT_SYSTEM.md`](TRANSPORT_SYSTEM.md) · kayıt biçimi: [`SAVE_FORMAT.md`](SAVE_FORMAT.md)

### Eklenenler

- **Yol türleri:** yerel yol, şehir yolu, ana arter, geniş bulvar ve otoyol; her birinin hızı,
  şerit sayısı, kapasitesi, bedeli ve bakımı ayrı. Yol aracında tür seçilir; var olan yolun
  üstünden sürüklemek türünü değiştirir (yükseltmede fark ödenir). Yol kaldırırken ağ
  bölünecekse önizleme kopacak yapıları söyler.
- **Köprüler:** kiriş (8 kare), kemer (14) ve asma (26) köprü; düz çizgi, iki ucu karada, suyun
  üstünden. Köprünün altındaki boşluk feribotun geçip geçemeyeceğini belirler.
- **Yol grafiği ve rota motoru:** yol karelerinden türetilen kavşak/kesim grafiği, yapıların yol
  giriş noktaları, süre modelleri (otomobil, otobüs, yürüme), A* ve hedefe köklü Dijkstra
  ağaçları, bellek sınırlı rota önbelleği.
- **Yolla erişim:** iş eşleştirmesi ve hizmet kapsamı kuş uçuşu yerine yol ağında dakikayla
  ölçülür. Yolu olmayan yapı hiçbir yere ulaşmaz; işe ulaşamayan çalışanlar ayrıca sayılır ve
  şehir panelinde "İşe ulaşamayan" satırında görünür.
  Hizmet kapsamı iki adımlı yüzen alan yöntemiyle, yol süresine göre ağırlıklı hesaplanır.
- **Yolculuklar ve trafik:** kentin gerçek durumundan iş, okul, hastane, alışveriş, eğlence,
  turist, ticari araç ve hizmet aracı yolculukları; yürüme, otomobil, taksi ve toplu taşıma
  arasında seçim; çok yollu (Dial) atama, BPR gecikmesi, saatlik yolculuk profilleri, gün sonu
  tıkanıklık çarpanları ve 30 günlük trafik geçmişi.
- **Otobüs:** otobüs durağıyla hat aracı (gidiş-dönüş ya da halka, 2–24 durak), sefer aralığı
  (5–60 dk), sefer saatleri 06.00–23.00, gereken araç sayısı, kapasite ve binemeyen yolcu,
  kalabalık cezası, bilet ücreti, işletme gideri.
- **Feribot:** feribot terminalleri arasında deniz yolu (8 yönlü A*), oyuncunun eklediği ara
  noktalar, köprü altı yüksekliği; adalar arası işe gidiş ve yolculuk.
- **Ekonomi:** yol ve köprü bakımı türe göre; durak ve terminal bakımı, ulaşım altyapısı
  bakımı; otobüs ve feribot bilet geliri ve işletme gideri (gün sonunda hesaplanır, ay sonunda
  kalem kalem işlenir).
- **Arayüz:** üst çubukta Ulaşım göstergesi ve paneli (bugünkü yolculuklar, biçimlere göre
  dağılım, yoldaki araç, hat listesi, bilet ücretleri); yol ayrıntısı (tür, kapasite, saatin
  iki yönlü trafiği, hız, gecikme); hat ayrıntısı; istatistiklerde Ulaşım sekmesi (30 günlük
  grafikler, en yoğun yollar, hat tablosu, karşılanamayan yolculuklar); yapı ayrıntısında yol
  bağlantısı, hizmet yapılarında ulaştığı konut sayısı; araç çubuğunda Hat aracı.
- **Yedi ulaşım bilgi katmanı:** yol ağı, yol bağlantıları, trafik yoğunluğu, yol
  erişilebilirliği, otobüs hatları, feribot hatları, hizmet erişim süreleri; her biri sayılı
  lejantla.
- **Görünüm:** yol türüne göre genişlik, şerit çizgisi, kaldırım ve kavşaklar; kiriş, kemer ve
  asma köprü modelleri; simülasyonun akımlarından doğan otomobil, taksi, servis aracı, kamyon,
  polis, itfaiye, ambulans ve çöp kamyonu; duraklarda duran ve doluluğunu gösteren otobüsler;
  terminalden çıkıp yanaşan feribotlar; gece-gündüz ışığı, gece pencereler ve farlar. Hepsi
  kodla üretilir; Ayarlar'da "Gece ve gündüz" ve "Araçlar" kapatılabilir (simülasyon değişmez).
- **Kayıt sürümü 3:** yol türleri, köprüler, hatlar, bilet ücretleri, kalabalık cezaları,
  hatların son günü, tıkanıklık çarpanları ve trafik geçmişi.
- **Testler:** `transport-graph`, `commute`, `traffic`, `transit`, `ferry`, `transport-layers`,
  `vehicles`, `save-v3` birim testleri (gerçek Aşama 2 kaydıyla); 19 adımlı uçtan uca ulaşım
  senaryosu masaüstünde fareyle ve telefonda dokunmayla; yerleşim testi ulaşım paneli, 13 katman,
  Ulaşım sekmesi, ayrıntı paneli ve düğmelerin gerçekten dokunulabilirliğiyle genişletildi.
  Aşama 2'nin yaşayan şehir senaryosu yeni kurala uyarlandı: mahalle önce yolsuz kurulur, kimsenin
  işe gidemediği şehir panelinde sayısıyla görülür, evle türbin arasına fareyle yol çekilince işe
  girilir.

### Değişenler

- Hizmet ve iş uzaklığı artık yol süresidir (Aşama 2'de kuş uçuşuydu): yola bağlı olmayan
  yapılar hizmet ve iş alamaz.
- Ziyaretçi, öğrenci ve hasta kapasiteleri yolculuk talebinde kullanıldığı için, kullanıldıkları
  yapıların panellerinde yeniden gösterilir.
- Telefonda: sekiz araç alt çubuğa kaydırmadan sığar; üst çubuktaki göstergeler sığmazsa kendi
  hücresinde yatay kayar (önceden sağdaki kaydet/menü düğmelerinin altına giriyordu); alttan
  açılan ayrıntı paneli kamera düğmelerinin önündedir (Kapat düğmesi örtülmez); hat çizerken ya
  da düzenlerken Ulaşım paneli kapanır ki duraklar haritada seçilebilsin. Ayrıntı panelindeki
  "haritada göster" düğmeleri (hizmet erişimi, trafik katmanı) paneli başlığına kadar küçültür;
  küçültülmüş panelin üstünde katmanın lejantı görünür (önceden açık panel lejantı gizliyordu).
- Yardım penceresi Aşama 3'ü, yol ve hat araçlarını anlatır.

### Performans ve boyut

- `npm run bench` (yol ızgaralı kent, 72.000 kişi): olağan saat ortanca 23–29 ms, en kötü 34–43 ms;
  aynı kent Aşama 2 kodunda aynı oturumda 28–30 ms / 42–46 ms (fark ölçüm gürültüsü içinde). Gün
  sonu adımı (günün trafik ataması) 65–84 ms, Aşama 2'nin gün sonundan ~40–55 ms fazla; günde bir
  kez gelir. Simülasyon ana iş parçacığında kaldı (ayrıntı `GAME_SYSTEMS.md` → Performans).
- Derlenmiş ana paket 1.366 kB (gzip 398 kB; Aşama 2'de ~1,2 MB / ~335 KB); Vite'ın 1.200 kB uyarı
  sınırını aşıyor (`TODO.md`).

### Uyumluluk

- Aşama 1 (sürüm 1) ve Aşama 2 (sürüm 2) kayıtları ve dışa aktarma dosyaları açılır: bütün
  yollar şehir yolu olur, köprü ve hat yoktur; haneler, işler, vergiler ve raporlar korunur.
  Eski bir kayıt açılınca oyun yeni kuralı (işe ve hizmete yoldan gidilir) bir kez söyler;
  kayıt, kaydedilince sürüm 3 olarak yazılır. Hiçbir kayıt sessizce silinmez.

## 0.2.0 — Aşama 2: Yaşayan Şehir (2026-12-02)

### Eklenenler

- **Zaman:** 01.01.2026 00:00'dan başlayan gerçek takvim; sabit 10 dakikalık simülasyon
  adımı; duraklat, 1×, 2×, 3× (Boşluk, Shift+0–3); Ayarlar'da gün uzunluğu (1, 2, 5, 10 dk;
  varsayılan 5). Sekme arka plandan dönünce zaman sıçramaz. Pencereler açıkken zaman durur
  (istatistik penceresi hariç).
- **Nüfus ve haneler:** elektriği ve suyu olan konutlara hane hane taşınma; aile, genç
  yetişkin, öğrenci ve emekli haneleri; eğitim düzeyi ve yaş grupları; kapasite asla aşılmaz.
- **İstihdam:** çalışanlar aynı adadaki, çalışan en yakın iş yerine yerleşir; personel oranı
  hizmet kapasitesini etkiler.
- **Mutluluk:** 11 etkenden ağırlıklı ortalama, saatte %10 yaklaşan yavaş değişim, şehir
  panelinde açıklamalı etken listesi. Nüfus yokken "—" gösterilir. Mutsuz haneler zamanla
  ayrılır.
- **Ekonomi:** konut ve ticari vergi (%0–25), yapı bakımı, elektrik/su üretim gideri, kamu
  hizmeti işletme gideri, yol/hat/boru bakımı. Saatlik birikim, ay sonu hesabı ve raporu,
  ay sonu tahmini, düşük bütçe uyarısı. Hiçbir yapı otomatik silinmez.
- **Elektrik:** Şebeke aracı (N) ile hat döşeme/kaldırma; bağlı bileşenler, bitişik yapıların
  iletimi, öncelik sınıflarıyla kesinti; kodla çizilen direkler ve sarkık teller.
- **Su:** su pompası (yeni yapı), arıtma tesisi ve su deposu; yer altı boruları; elektrik–su
  bağı (pompa ve arıtma elektrik, santral su ister).
- **Hizmet kapsamı:** yarıçap, etkin kapasite (personelle) ve yük; aynı ada sınırı; kuş uçuşu
  uzaklık yolculuk süresi diye sunulmaz.
- **Bilgi katmanları (L):** elektrik, su, hizmet kapsamı, nüfus yoğunluğu, konut doluluğu,
  mutluluk; her biri simgeli ve sayılı lejantla.
- **Şehir istatistikleri (C):** Genel, Ekonomi, Enerji, Su, Hizmetler, Nüfus sekmeleri;
  gerçek günlük örneklerden ve ay raporlarından grafikler, her grafiğin tablo görünümü.
- **HUD:** tarih, saat, hız, para, nüfus, mutluluk ve altyapı göstergeleri; ekonomi, şehir ve
  altyapı panelleri; yapı ayrıntılarında çalışma durumu, elektrik, su, sakinler, personel ve
  aylık para; inşa menüsünde bakım, gereksinim ve hizmet değerleri.
- **Kayıt sürümü 2:** zaman, hız, haneler, rastgele üreteç, birikim, raporlar, örnekler,
  vergiler, depolar, hat ve borular. Kayıt listesinde oyun tarihi ve nüfus.
- **Testler:** zaman, nüfus, ekonomi, elektrik, su, hizmet, bilgi katmanı, kayıt v2, model ve
  Türkçe ek birim testleri; panelde yalnızca simüle edilen değerlerin görünmesi; 15 adımlı
  uçtan uca şehir testi; masaüstü ve telefon yerleşim testi.
- **Performans ölçümü:** `npm run bench` üç boyutta kent kurup saat başı adımın süresini
  yazar (büyük kent ~28.800 kişi: ~10 ms; çok büyük ~72.000 kişi: ~25–30 ms). Mutluluk hesabı
  hane başına nesne üretmez.

### Değişenler

- Yapı panellerindeki konut/iş/elektrik/su değerleri artık gerçek kullanımı gösterir.
- İnşa menüsü ve yapı paneli yalnızca simülasyonun kullandığı değerleri gösterir: hiçbir
  sistemi etkilemeyen ziyaretçi, öğrenci ve hasta kapasitesi satırları kaldırıldı (veri
  Aşama 3 için katalogda duruyor).
- İngilizce üst etiketler `lang="en"` taşır; Türkçe büyük harf kuralı "City"yi "CİTY" yapmaz.
- Yardım penceresi Aşama 2'nin durumunu, yeni kısayolları (Boşluk, Shift+0–3, N, L, C) ve
  şebeke aracını anlatır.
- Belgeler: `docs/MIMARI.md` → `docs/ARCHITECTURE.md`, `docs/YOL_HARITASI.md` →
  `docs/ROADMAP.md`; yeni `GAME_SYSTEMS.md`, `CHANGELOG.md`, `TODO.md`.

### Uyumluluk

- Aşama 1 (sürüm 1) kayıtları ve dışa aktarma dosyaları açılır; şehir 01.01.2026'da boş
  nüfusla başlar. Daha yeni bir sürümün kaydı anlaşılır bir iletiyle reddedilir; hiçbir
  kayıt sessizce silinmez.

## 0.1.0 — Aşama 1: Altyapı ve kurma

- Tohumdan üretilen takımadalar, izometrik görünüm, 42 yapı ve kodla üretilen modeller,
  yollar, arazi araçları, ada keşfi, bütçe, kayıt sistemi, Türkçe arayüz, masaüstü ve
  dokunmatik kontroller.
