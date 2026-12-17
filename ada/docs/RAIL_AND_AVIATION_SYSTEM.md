# ADA — Raylı sistemler ve havacılık (Aşama 4)

Bu belge tramvayın, metronun, banliyö treninin, hızlı trenin ve uçuşların **gerçekte nasıl
hesaplandığını** anlatır. Yol ağı, otobüs, feribot, trafik ataması ve ortak durak ağı
[`TRANSPORT_SYSTEM.md`](TRANSPORT_SYSTEM.md)'dedir; raylı ve hava hatları aynı durak ağına,
aynı ulaşım biçimi seçimine ve aynı trafik atamasına katılır. Sayılar şu dosyalardadır ve buradaki
değerler oradan alınmıştır (bir sayı değişirse bu belge de güncellenir):

- `src/game/catalog/rail.ts` — ray türleri (`TRACK_TYPES`), ray araçları (`RAIL_VEHICLES`), sekiz yön;
- `src/game/catalog/air.ts` — uçaklar (`AIRCRAFT`), harita dışı varışlar (`VIRTUAL_DESTINATIONS`),
  havalimanı sabitleri (`AIRPORT`);
- `src/game/catalog/buildings.ts` — istasyon, depo, giriş, terminal, park yeri ve kule değerleri;
- `src/game/sim/balance.ts` — `TRANSIT` (sefer aralıkları, ücretler, sefer saatleri), `TRAVELERS`
  (tercih profilleri), `MODE_CHOICE` (konfor, güvenilirlik), `AIR` (uçuş talebi ve tarife).

İlkeler Aşama 3'le aynıdır: ışınlanma yok (her yolculuk yol, ray, deniz ya da hava yolunda), süre
uzaklıktan değil gerçek yoldan ve aracın ivme, fren ve hız sınırlarından gelir, her sayı
simülasyondan gelir, görsel trenler ve uçaklar simülasyonu değiştirmez, sonuç belirlenimcidir.
Ölçek **1 kare = 100 m**.

## Dosyalar

| Dosya | Görevi |
| --- | --- |
| `game/catalog/rail.ts`, `catalog/air.ts`, `catalog/availability.ts` | Ray türleri, ray araçları, uçaklar, varışlar; hangi yapı ve rayın kurulabildiği |
| `game/rules/rail.ts` | Ray, tünel, taksi yolu ve pist çizme/kaldırma kuralları, ray köprüsü ve yol üstü geçit |
| `game/transport/RailNetwork.ts` | Ray katmanları üzerinde yönlü rota, gerçek hız profili, peronlar ve depolar |
| `game/transport/railLines.ts` | Raylı hattın çözümü: güzergâh, tur süresi, gereken araç, depo yeri, uyarılar |
| `game/transport/stations.ts` | Metro girişlerinin istasyona bağlanması, aktarma süresi, istasyon kapasitesi ve adı |
| `game/transport/airports.ts`, `airLines.ts` | Havalimanı kompleksleri; uçuş hattının çözümü (taksi, koşu, uçuş, park yerleri) |
| `game/transport/lines.ts`, `lineDraft.ts` | Ortak hat tanımı, sefer düzeni (gündüz/gece), günlük gider, hat renkleri; taslakta durak ekleme (sona, araya, başa), taşıma, yön çevirme |
| `game/sim/TransitSystem.ts` | Durak ağı (tercih profiline göre), aktarma merkezleri, yük, gelir-gider, istasyon günleri |
| `game/sim/AirSystem.ts`, `airDemand.ts`, `airBoard.ts` | Uçuş tarifesi ve pist kuyruğu, uçuş talebi, kalkış/varış panosu |
| `game/sim/transitStats.ts`, `networkLayers.ts`, `railLayers.ts` | Tür istatistikleri, ağ katmanları, yer altı görünümü |
| `engine/rail/` | Ray, tünel ve viyadük çizimi, yer altı görünümü, görsel trenler (`railFleet.ts`, saf mantık) |
| `engine/air/` | Uçak modelleri, görsel uçaklar (`airFleet.ts`, saf mantık), hava tarafı yerleşimi |
| `engine/buildings/models/rail.ts`, `air.ts` | İstasyon, depo, giriş, terminal, park yeri ve kule modelleri |
| `ui/hud/LineFleet.tsx`, `ScheduleFields.tsx`, `AirLineOptions.tsx`, `AirPanels.tsx`, `HubInfo.tsx`, `ModeStats.tsx`, `TransportStats.tsx` | Araç alımı, sefer saatleri, uçuş seçenekleri, havalimanı ve aktarma merkezi bilgisi, tür istatistikleri |

## Ray türleri

Bir ray karesi sekiz komşusuna bağlanabilir (köşe komşusu 141,4 m). Bağlantı maskesi
`world.trackLink` (yüzey) ve `world.tunnelLink` (yer altı) dizilerinde, bit `d` yönü `DIR8_DX/DZ[d]`
(0 kuzey, saat yönünde) olacak biçimde saklanır.

| Tür | Aile | Düzey | Hat | Hız | Viraj (45°/90°) | En büyük dönüş | Yol | Köprü | Bedel/kare | Bakım/kare/ay |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Tramvay hattı | tramvay | yüzey | çift | 50 km/sa | 30 / 20 | 90° | yolla birlikte | var | 1.600 ₺ | 16 ₺ |
| Tek hatlı tramvay | tramvay | yüzey | tek | 50 km/sa | 30 / 20 | 90° | yolla birlikte | var | 1.000 ₺ | 10 ₺ |
| Metro tüneli | metro | yer altı | çift | 80 km/sa | 55 / — | 45° | bağımsız | — | 5.200 ₺ | 45 ₺ |
| Banliyö demiryolu | demiryolu | yüzey | çift | 120 km/sa | 80 / — | 45° | üstünden geçit | var | 2.200 ₺ | 22 ₺ |
| Hızlı tren yolu | demiryolu | yüzey | çift | 250 km/sa | 160 / — | 45° | üstünden geçit | var | 6.500 ₺ | 60 ₺ |
| Taksi yolu | havalimanı | yüzey | tek | 35 km/sa | 25 / 15 | 90° | kesemez | yok | 900 ₺ | 8 ₺ |
| Pist | havalimanı | yüzey | tek | 300 km/sa | — | düz | kesemez | yok | 4.000 ₺ | 40 ₺ |

**Çizim kuralları** (`rules/rail.ts`; önizleme ve uygulama aynı denetimi kullanır):

- Bağlantılar yalnızca aynı ailede kurulur (banliyö ile hızlı tren yolu birbirine bağlanır, tramvayla
  bağlanmaz). Bir karede her bağlantının, türün izin verdiği açıyla devam edebileceği bir eşi olmalıdır;
  tek bağlantılı kare ray sonudur (tampon). İki çapraz ray birbirini kesemez.
- Yüzey rayı yapının içinden geçemez. Tramvay yol karesinde yolla birlikte durur (sokak tramvayı);
  demiryolu yolun üstünden düz bir geçitle (viyadük, kare başına +2.800 ₺, bakım +28 ₺) geçer; taksi
  yolu ve pist yolu kesemez. Eğim sınırı türe göredir (yer altında sınır yok).
- Su ancak gerçek bir ray köprüsüyle geçilir: düz, iki ucu karada, en uygun köprü türünün açıklığı
  içinde; köprü kodu yol köprüleriyle aynıdır (`world.trackBridge`). Köprünün bedeli eklenir.
- Metro tüneli yer altında (`world.tunnel`) yalnızca kendi katmanına bakar; yüzeydeki hiçbir şeyle
  çakışmaz.
- Aynı ailede tür değiştirmek (banliyö → hızlı tren yolu) fark kadar ödenir. Kaldırmada bedelin yarısı
  iade edilir.

## Ray ağı ve süreler — `RailNetwork`

- **Durum = (kare, yön):** tren bir karenin ortasında hangi yöne gidiyor. Trenler yalnızca ileri
  gider; bir karede dönüş, ray türünün izin verdiği açıyı aşamaz (farklı türlerin buluştuğu kavşakta
  sınır küçük olanınkidir). Geri dönüş yalnızca gidiş-dönüş hattının uç istasyonlarında olur.
- **Hız profili:** her bacakta tren durarak başlar, aracın ivmesiyle hızlanır, her düğümün hız
  sınırına (ray, viraj ve aracın en yüksek hızından küçüğü) uyar, durağa freniyle yaklaşır. Süre bu
  profilin süresidir; kuş uçuşu uzaklık kullanılmaz.
- **Peron:** istasyonun peron tarafı katalogdadır: tren istasyonu ve garlar arka kenara paralel ray
  karesine ("arka"), tramvay durağı ön kenarın önündeki raya ("ön"), metro istasyonu altındaki tünele
  ("alt") yanaşır. Peron, trenin boyu kadar (vagon sayısı × vagon boyu) düz ve uygun ray ister.
- **Depo:** depo, katalogdaki tarafından (`connect`) hattın raylarına bağlanır; aynı ray bileşenindeki
  depoların yerleri ortak bir havuzdur, hatlar kimlik sırasıyla yer alır.

## Raylı araçlar

| Araç | Raylar | Vagon × boy | Kapasite | Hız | İvme / fren | Durakta | Bedel | Günlük gider | Elektrik | Depo yeri |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Tramvay | tramvay | 3 × 11 m | 200 | 70 km/sa | 1,2 / 1,3 m/s² | 0,4 dk | 60.000 ₺ | 150 ₺ | 0,25 ₺/km | 1 |
| Metro treni | metro | 6 × 20 m | 900 | 80 km/sa | 1,0 / 1,1 | 0,5 dk | 240.000 ₺ | 420 ₺ | 0,6 ₺/km | 1 |
| Banliyö treni | banliyö, hızlı tren yolu | 6 × 22 m | 1.100 | 140 km/sa | 0,8 / 0,9 | 1 dk | 320.000 ₺ | 600 ₺ | 0,8 ₺/km | 1 |
| Hızlı tren | hızlı tren yolu, banliyö | 8 × 25 m | 450 | 280 km/sa | 0,5 / 0,6 | 2 dk | 900.000 ₺ | 2.200 ₺ | 2,0 ₺/km | 2 |

Araç ile ray arasındaki uyum veridir (`tracks`): hızlı tren metro ya da tramvay rayına giremez.
Banliyö rayında hızlı tren rayın 120 km/sa sınırına uyar.

## İstasyonlar, girişler ve depolar

| Yapı | Hat | Peron | Aktarma | Saatlik kapasite (biniş + iniş) |
| --- | --- | --- | --- | --- |
| Tramvay durağı (1×1) | tramvay | ön | 1 dk | 1.500 |
| Tramvay istasyonu (2×1) | tramvay | ön | 1,5 dk | 4.000 |
| Metro istasyonu (2×1) | metro | alt | 2 dk | 20.000 |
| Aktarma istasyonu (3×3) | metro | alt | 2,5 dk | 36.000 |
| Tren istasyonu (4×2) | banliyö | arka | 2,5 dk | 14.000 |
| Şehirlerarası istasyon (5×2) | banliyö, hızlı tren | arka | 3 dk | 16.000 |
| Hızlı tren garı (6×2) | hızlı tren | arka | 3 dk | 12.000 |

- **Yürüme alanı:** istasyonun katalog yarıçapı, otobüs durağıyla aynı kuralla yürüme süresine
  çevrilir (yarıçap × 100 m × 1,3 ÷ 80 m/dk) ve istasyonun yol bağlantısından ölçülür. Hatta durak
  olabilmesi için istasyon çalışır durumda (elektrik, su) ve yola bağlı olmalıdır.
- **Metro girişi:** ayak izleri arasında en çok 4 kare olan en yakın metro istasyonuna bağlanır (bir
  giriş tek istasyona) ve o istasyonun yürüme alanını girişin çevresine genişletir; girişten perona
  1,5 dk eklenir.
- **Aktarma:** aynı istasyonda hat değiştirmek istasyonun aktarma süresi kadar sürer; iki durak
  arasında yürüyerek aktarma en çok 6 dk'dır (`TRANSIT.transferWalkMinutes`).
- **İstasyon kalabalığı:** gün sonunda her istasyonun dünkü biniş + inişi, en yoğun saati ve
  kapasiteye oranı yazılır; oran 1'i aşarsa istasyonda binen herkesin bekleme cezası ertesi gün
  artar (aşım × 15 dk, dünküyle yarı yarıya harmanlanır). Kapasitesini ilk kez aşan istasyon için
  bildirim çıkar.
- **Depolar:** tramvay deposu 10, metro deposu 14, tren deposu 12 depo yeri (hızlı tren 2 yer
  kaplar). Hat, raylarına bağlı ve çalışan bir depo olmadan çalışmaz.
- İstasyon adı kayda yazılmaz: adanın adı ve o adadaki aynı türden istasyonların kuruluş sırası
  ("Mavi Koy 2").

## Raylı hat — `railLines.ts`

- Hat aracında tür seçilir, istasyonlar haritada sırayla seçilir (gidiş-dönüş ya da halka, 2–24 durak;
  araya ekleme düğmesiyle iki durağın arasına, "Başa durak ekle" ile gidiş-dönüş hattının başına).
  Durak satırı tutamağından sürüklenerek ya da oklarla yeniden sıralanır, "Yönü çevir" durakları ters
  sıraya koyar; hat adı ve rengi taslakta seçilir (`lineDraft.ts`: `moveDraftStop`, `reverseDraft`;
  aynı durak art arda gelemez). Tren ara durakta geri dönemez: düz bir hatta durakları karıştıran sıra
  "raylar bağlı değil ya da tren bir virajı dönemiyor" diye reddedilir, kurulu hat eski sırasıyla
  çalışmayı sürdürür. Taslakta **araç sayısı** seçilir (önerilen 2) ve
  önizleme araçların bedelini gösterir; "Hattı kur" araçları satın alır (bedeli son işlemlere hattın
  adıyla yazılır). Kurulu hatta araç eklenir ya da satılır.
- **Çözüm:** her bacak yönlü en kısa yoldur; halka başladığı yönde kapanmalıdır. Tur süresi =
  bacakların profil süresi + istasyon beklemeleri. Gereken araç = ⌈tur ÷ sefer aralığı⌉.
- **Çalışan araç** = en az(depoda yer bulan satın alınmış araç, gereken). Araç azsa etkin sefer
  aralığı tur ÷ çalışan araca uzar ve hat uyarı verir; fazla araç boşta kalır. Tek hatlı kesimde
  karşılıklı trenler birbirini bekler: en kısa aralık ⌈2 × en uzun tek hatlı kesim süresi + 0,5⌉ dk.
- **Uyarılar ve sorunlar** hat ayrıntısında yazar: durak yok/çalışmıyor/yola bağlı değil, perona tren
  sığmıyor, raylar bağlı değil ya da virajı dönemiyor, depo yok ya da dolu, araç yok, gereken araç
  çalışmıyor, istasyonlar yakın (tren bir bacakta sınırın %60'ına çıkamıyor; ör. "en çok 96 km/sa").
  Çözülemeyen hat çalışmaz; kayıttaki tanımı silinmez.
- **Sefer düzeni:** sefer aralığı 5–60 dk (hızlı trende ayrıca 90 ve 120); varsayılan tramvay 10,
  metro 5, banliyö 15, hızlı tren 60 dk. Gündüz seferleri hattın ilk ve son saati arasındadır
  (varsayılan 06.00–23.00). **Gece seferi** isteğe bağlıdır (15, 20, 30, 45 ya da 60 dk): son saatten
  ertesi günün ilk saatine kadar o aralıkla, satın alınmış araçlarla çalışır; gece kapasitesi hat
  ayrıntısında yazar. Gece seferi olmayan hattın trenleri sefer saati dışında çekilir.

## Uçuşlar

### Havalimanı kompleksi — `airports.ts`

Bir havalimanı tek bir yapı değildir. Pist ve taksi yolları bir hava tarafı ağı kurar; bu ağa ön
cephesiyle bağlanan **apron park yerleri**, arka cephesi park yerlerine ya da taksi yoluna değen
**yolcu terminalleri** ve en yakın pist karesine en çok 12 kare uzaktaki **kontrol kuleleri** birlikte
bir kompleks olur. Terminale bitişik park yeri köprülü kapıdır; değilse yolcular otobüsle taşınır ve
yer hizmeti 10 dk uzar. **Bölgesel havalimanı** (8×5) kendi 800 m pisti, 2 park yeri, terminali ve
kulesiyle tek başına bir komplekstir.

| Yapı | Değer |
| --- | --- |
| Yolcu terminali (4×2) | saatte 1.200 yolcu (geliş + gidiş) |
| Apron park yeri (2×2) | bir uçak |
| Kontrol kulesi (1×1) | pistlerde saatte 30 hareket (kalkış + iniş), menzil 12 kare |
| Bölgesel havalimanı (8×5) | 800 m pist, 2 park yeri, saatte 500 yolcu ve 12 hareket |

Kompleks uçuş yapmak için hava tarafına bağlı bir pist (en az iki kare, düz), taksi yoluna bağlı
bir park yeri, pistlere yakın çalışan bir kule ve çalışan bir terminal (elektrik ve su) ister;
eksikleri hat ve havalimanı ayrıntısında yazar.

### Uçaklar ve varışlar

| Uçak | Koltuk | En kısa pist | Menzil | Seyir | Dönüş hazırlığı | Bedel | Günlük gider | km gideri |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Pervaneli uçak | 70 | 800 m | 1.500 km | 500 km/sa | 25 dk | 1.200.000 ₺ | 2.500 ₺ | 1,2 ₺ |
| Dar gövdeli jet | 180 | 1.800 m | 5.500 km | 800 km/sa | 40 dk | 3.400.000 ₺ | 6.000 ₺ | 3,6 ₺ |
| Geniş gövdeli jet | 320 | 2.500 m | 13.000 km | 870 km/sa | 60 dk | 7.500.000 ₺ | 12.000 ₺ | 6,5 ₺ |

Harita dışındaki varışlar oyuncunun kurduğu yerler değildir; arayüzde her zaman "harita dışı" diye
yazar ve yalnızca uçuşun yönünü, uzaklığını ve talep payını belirler: Anakent (180 km), Başkent
(420), Sahil Kenti (260), Kuzey Adaları (140), Doğu Metropolü (950), Batı Başkenti (2.300), Uzak Doğu
Kavşağı (7.800).

### Uçuş hattı — `airLines.ts`

- Hat iki havalimanı arasında ya da bir havalimanından harita dışındaki bir varışa çalışır (iki
  havalimanı en az 3 km uzak olmalı; varış menzil içinde olmalı; pist uçağa yetmeli). Hattın
  uçakları satın alınır ve ana üssün (ilk havalimanı) park yerlerinde durur; park yerleri havalimanı
  başına bir havuzdur, hatlar kimlik sırasıyla paylaşır. Sefer aralığı 30–480 dk (varsayılan 180).
- **Süre** gerçek yollardan gelir: park yerinden pistin kalkış ucuna taksi (taksi yolu ağında yönlü
  en kısa yol ve hız profili), 1 dk hizalanma, kalkış koşusu (en kısa pistin %60'ı, kalkış hızına
  kadar), uçuş (uzaklık ÷ seyir + tırmanış ve alçalma; 400 km'den kısa uçuşta orantılı, en az %25'i),
  iniş koşusu, pistten çıkış ve park yerine taksi. Pist her havalimanında tek yönde kullanılır
  (kalkış ucu park yerlerine daha yakın olan uç).
- **Tarife ve pist kuyruğu** (`AirSystem`): ilk saatten başlayarak etkin sefer aralığıyla ana üsten
  gidiş, karşı uçta hazırlıktan sonra dönüş. Gün ayrık olaylarla oynatılır: her kalkış ve iniş pisti
  60 ÷ saatlik hareket kapasitesi dakika kullanır; pist doluysa uçak bekler, gecikme sonraki seferlere
  yayılır. Harita dışındaki varışın pisti sınırsız sayılır. Uçuş numarası hat kodu ve sırasıdır
  ("U501": gidiş tek, dönüş çift).
- **Talep** (`airDemand.ts`): konut sakini, otel misafiri ve ofis/ticaret çalışanı günde belli bir
  olasılıkla uçar (0,01; 0,25; 0,01). Bu kişiler varışlara ağırlıklarıyla dağılır (harita dışı
  varışların katalog ağırlığı; haritadaki havalimanının çevresindeki 10.000 kişi başına 1). En yakın
  hizmet veren havalimanı kullanılır; kara yolculuğu talebi azaltır (e^(−0,03 × dk), en çok 90 dk);
  bilet ve günlük sefer sayısı talebi değiştirir; haritadaki iki havalimanı arasında uçmak kara
  yolculuğuyla yarışır. Hizmet edilmeyen varışa giden talep kaybolur. Yolcular seferlere kalkış saati
  tercihine göre bölünür; koltuk ve terminalin saatlik kapasitesi aşılmaz.
- **Kalkış ve varış panosu** (`airBoard.ts`): havalimanı ayrıntısında, günün tarifesindeki uçuşlar ve
  evreleri (kapıda, taksi ve pist sırası, havada, inişten sonra taksi, park yerinde), tarife ve
  gerçekleşen saat, rötar.

## Yolcular — tercih profilleri ve çok türlü yolculuk

Her yolculuk amacının yolcuları üç profile bölünür ve her profil toplu taşımada kendi en iyi yolunu
ve kendi ulaşım biçimini seçer (herkes en hızlı yolu seçmez):

| Profil | Zaman değeri | Bekleme | Yürüme | Aktarma | Kalabalık | Konfor | Güvenilirlik |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Zamanı değerli | 0,30 ₺/dk | 1,5 | 1,2 | 1 | 1 | 0,5 | 1,5 |
| Tutumlu | 0,08 ₺/dk | 1 | 0,9 | 0,8 | 0,6 | 0,5 | 0,6 |
| Rahatına düşkün | 0,15 ₺/dk | 1,3 | 1,5 | 2,2 | 2 | 1,5 | 1 |

Payları amaca göredir (işe gidiş 0,4 / 0,4 / 0,2; okul 0,15 / 0,65 / 0,2; diğer 0,25 / 0,45 / 0,3;
turist 0,3 / 0,2 / 0,5; havalimanına 0,45 / 0,15 / 0,4). Bilet, taksi ücreti ve otomobil gideri ₺
olarak hesaplanıp profilin zaman değerine bölünür. Hat türünün konforu (otobüs 1,1, feribot 0,9,
tramvay ve metro 1, banliyö 0,95, hızlı tren 0,85) ve güvenilirliği (yolculuk dakikası başına beklenen
gecikme: otobüs 0,12, feribot 0,08, tramvay 0,05, metro 0,02, banliyö 0,04, hızlı tren 0,03) profilin
ağırlığıyla algılanan süreye eklenir.

- Durak ağı bütün hat türlerini birlikte taşır: bir yolculuk otobüsle istasyona gidip metroya, oradan
  banliyöye aktarabilir. Her binişte bilet ödenir (aktarma iki kez öder).
- Yolculuğun **ana türü** en uzun süre binilen türdür; günlük özet ana türe göre yolculuğu, aktarma
  sayısını ve aktarmalı/çok türlü payını yazar.
- **Aktarma merkezi:** yürüyerek aktarma mesafesindeki duraklar kümesi; çekirdeği otobüs dışı hatların
  durakları ve havalimanı terminalleridir. En az iki tür ya da otobüs dışı en az iki hat buluşuyorsa
  merkezdir; ayrıntısında hatları, türleri ve dünkü aktarmalar yazar.
- Havalimanına gidiş-dönüş de aynı biçim seçiminden geçer (otomobil, taksi, toplu taşıma).

## Ekonomi

- **Yapım:** ray kare başına (viyadük, köprü ve ağaç temizliği eklenir); araçlar ve uçaklar
  satın alınır. Satılan araç ya da uçak (hat kaldırılınca da) alış fiyatının yarısıyla iade edilir;
  uçuş hattında uçak türü değişirse eski uçaklar satılıp yenileri alınır.
- **Bilet:** her binişte; varsayılan/en çok: tramvay 1/5, metro 1,5/6, banliyö 2/10, hızlı tren 6/30 ₺;
  uçuşta 100 km başına 5 ₺ (en çok 15), bilet = ücret × en az 1, uzaklık ÷ 100 km.
- **İşletme:** çalışan araç × günlük gider × (sefer saati ÷ 17) — gece seferi ayrıca, gece çalışan
  araçla. **Çekiş elektriği:** günlük sefer × tur uzunluğu (km) × aracın km başına elektriği; hat
  türünün kendi kalemine ("Tramvay elektriği" …) yazılır. Uçuşta uçak başına günlük gider (uçuş
  saatleriyle orantılı) + her seferin uçulan km × km gideri.
- **Altyapı bakımı** ray ailesine göre: ray kareleri (viyadük ve ray köprüsü dahil) + o ailedeki
  istasyon, depo, giriş ve havalimanı yapıları ("Tramvay rayı ve durak bakımı", "Metro tüneli ve
  istasyon bakımı", "Demiryolu ve istasyon bakımı", "Havalimanı ve pist bakımı"). Banliyö ve hızlı tren
  demiryolu altyapısını paylaşır.
- **Havalimanı yolcu geliri:** şehirdeki bir havalimanından kalkan ya da oraya inen her gerçek uçak
  yolcusu terminalde 1,5 ₺ harcar (iki ucu şehirde olan uçuşun yolcusu iki kez sayılır).
- Gelir ve giderler gün sonunda o günün yolcularından hesaplanır, ay boyunca birikir ve ay sonunda
  kalem kalem kasaya işlenir; son işlemlerde "Tramvay biletleri · Ocak 2026" gibi görünür. Kalemler
  `src/game/sim/state.ts` → `ACCOUNT_LABELS`.

## Arayüz

- **İnşa menüsü:** Tramvay, Metro, Demiryolu ve Havalimanı sekmelerinde yapılar ve ray kartları.
  Ray kartı ray aracını açar: türü seçilir, iki kare arasında sürüklenir; önizleme bedeli ve
  döşenemeyen karenin nedenini yazar; kaldırma kipi aynı araçtadır.
- **Yer altı görünümü:** metro tüneli, metro yapıları ya da metro hattı aracı seçilince kendiliğinden
  açılır, araç değişince kapanır; Katmanlar menüsünden de açılır. Tüneller hat renkleriyle, peronlar,
  girişlerin bağlandığı istasyon, depolar ve istasyon adları yüzeyin üstünde kesit gibi çizilir.
- **Hat aracı ve hat ayrıntısı:** araç sayısı (satın alma ve satış), sefer aralığı, sefer saatleri ve
  gece seferi, çalışan ve satın alınmış araç, tur süresi, günlük sefer, dünkü yolcu/taşınan/gelir/gider,
  uyarılar. Uçuş hattında uçak türü ve harita dışı varış ya da ikinci havalimanı seçilir.
- **Yapı ayrıntısı:** istasyonda ad, saatlik kapasite, hat değiştirme süresi, bağlı giriş, dünkü
  biniş + iniş, en yoğun saat ve kalabalık cezası; girişte bağlandığı istasyon ve perona yürüme;
  depoda kendi yeri ve bağlı ağdaki dolu yer; havalimanında pist, park yerleri, saatlik kapasite,
  inebilen uçaklar ve kalkış/varış panosu; aktarma merkezinde türler, hat sayısı ve bugünkü aktarma.
- **İstatistikler → Ulaşım:** Tramvay, Metro, Banliyö, Hızlı tren ve Hava ulaşımı bölümleri (günlük
  taşınan yolcu ve kapanmış ayların gelir-gideri grafikleri, bu ayın ay sonu tahmini, hat tablosu,
  istasyon ya da havalimanı tablosu), aktarma merkezleri ve toplam yolculuk (ana türe göre, aktarma
  payı).
- **Katmanlar:** Tramvay ağı, Metro ağı, Banliyö ağı, Hızlı tren ağı, Havalimanı ve uçuş rotaları,
  Yolcu yoğunluğu, Aktarma merkezleri ve Yer altı görünümü; her biri sayılı lejantla.

## Görünüm

- Raylar, traversler, katener direkleri ve telleri, viyadükler, ray köprüleri, pist ve taksi yolu
  işaretleri (gece kenar ve eşik ışıkları); istasyon, depo, giriş, terminal, park yeri ve kule modelleri; tramvay, metro, banliyö,
  hızlı tren vagonları ve üç uçak modeli. Hepsi kodla üretilir (dosya yok).
- **Görsel trenler** (`railFleet.ts`) hattın çözümündeki ray eğrilerini ve hız profilini izler:
  kalkışta hızlanır, virajda yavaşlar, durağa yaklaşırken frenler, istasyonda bekler; gidiş-dönüş
  ucunda karşı hatta geçer. O saatte çalışan tren sayısı sefer düzeninden gelir; sefer saati
  dışındaki trenler silikleşerek çekilir. Pencereler o saatin doluluğunu gösterir, farlar gece yanar.
- **Görsel uçaklar** (`airFleet.ts`) günün tarifesini (gerçekleşen ayrılış, kalkış, teker koyma,
  varış; pist kuyruğu ve kapı beklemeleriyle) ağır çekimde yeniden oynatır: park yerinden itilir,
  taksi yolunda kalkış ucuna gider, sıra bekler, hizalanır, koşar, kalkar ve tırmanarak uzaklaşır;
  iniş tersinden. Oyun saati görsel saatten çok hızlı aktığı için oynatım tarifenin uçuşlu bölümünü
  döngüyle oynatır; hattın uçuş saatleri dışında uçaklar ana üste park eder.
- Görsel saat araçlarla aynıdır (`GAME_MINUTES_PER_SECOND`, 1× hızda saniyede 0,132 oyun dakikası);
  duraklatınca durur. Trenler ve uçaklar simülasyonu değiştirmez ve kayda yazılmaz. Ayarlar →
  **Araçlar** kapalıyken çizilmez.

## Kayıt — sürüm 4

Raylar ve tüneller (`world.track`, `trackLink`, `trackBridge`, `tunnel`, `tunnelLink`), hatların araç
sayısı, sefer saatleri ve gece aralığı, uçuş hattının uçak türü ve varışı, istasyon kalabalığı ve
istasyon günleri, son günün uçuşları (`sim.air`) ve yeni ay hesabı kalemleri kayda yazılır. Ray grafiği,
hat ve uçuş çözümleri, günün tarifesi, aktarma merkezleri, istasyon adları, trenlerin ve uçakların
konumları yazılmaz: dünyadan ve oyun saatinden yeniden türetilir. Sürüm 1–3 kayıtları açılır.
Alan alan: [`SAVE_FORMAT.md`](SAVE_FORMAT.md).

## Testler

| Dosya | Denetlediği |
| --- | --- |
| `tests/rail.test.ts` | araç–ray uyumu, çizim kuralları (aile, viraj sınırı, çapraz kesişme, yapı, yol ve geçit, su ve ray köprüsü, kaldırma ve iade), hız profili, hat çözümü, araç alımı ve depo yeri, tek hat, halka, aktarma süresi, metro girişi, istasyon kalabalığı, hızlı tren, sefer saatleri, kapalı biçim |
| `tests/trains.test.ts` | görsel trenler: ray eğrileri, hız profilinin okunması, o saatte çalışan tren sayısı, gece seferi, peronda duruş, duraklatma ve hız, sıçramasız tur |
| `tests/line-schedule.test.ts` | taslakta araya durak ekleme ve geri alma, sefer saatleri, gece seferi (araç, gider, kapasite, gece otobüsleri), kayıtta sefer saatleri |
| `tests/line-editor.test.ts` | hat düzenleyicisi: durak taşıma (oklar ve sürükleme), art arda aynı durak, başa ekleme ve geri alma, yön çevirme, feribot ara noktalarının korunması, hat rengi (kurulum, düzenleme, kayıt), gerçek tramvay ve otobüs hattında yeni sıra |
| `tests/multimodal.test.ts` | tercih profilleri ve payları, profillere göre hat ve biçim seçimi, aktarmada iki bilet, metro → otobüs, metro + banliyö, feribot + banliyö, aktarma merkezleri, yaya bağlantısı olmayan duraklar |
| `tests/air.test.ts`, `air-lines.test.ts` | uçak, pist ve menzil, havalimanı kompleksi ve eksik parçaları, taksi rotası, uçuş hattı çözümü, uçak alımı ve park yerleri, tarife ve pist kuyruğu, gecikmenin yayılması, talep (erişim, bilet, sıklık, kara yolculuğuyla yarış), kapasite, gelir-gider, kayıt |
| `tests/air-ui.test.ts`, `air-fleet.test.ts` | filo bedeli, uçuş evreleri ve kalkış/varış panosu; görsel uçakların itme, taksi, kuyruk, koşu, kalkış, harita dışına uçuş, iniş ve park yerine dönüşü |
| `tests/transit-stats.test.ts`, `network-layers.test.ts`, `transport-economy.test.ts` | toplam yolculuk ve aktarma özetleri, istasyon ve merkez tabloları, kalabalık bildirimi, tür bütçesi; ağ katmanlarının lejant sayıları; tür başına hesap kalemleri ve havalimanı yolcu geliri |
| `tests/save-v4.test.ts`, `save-phase4.test.ts` | sürüm 4 kayıt-yükleme eşitliği (bütün türlerle, ay sonunu geçerek), bozuk ve rastgele bozulmuş alanlar, gerçek Aşama 3 kaydı |
| `tests/determinism.test.ts`, `perf.test.ts` | raylı ve hava ulaşımlı kentin izi; 7.200 / 28.800 / 72.000 nüfus ölçümü (`npm run bench`) |
| `e2e/rail.spec.ts` | 29 adımlı senaryo: tramvay, metro, banliyö, hızlı tren, havalimanı, uçuş, türler, gelir-gider, gece seferi, kaydet → yenile → devam; masaüstünde fareyle, telefonda dokunmayla |
| `e2e/line-editor.spec.ts` | hat düzenleyicisi arayüzde: renk, tutamaktan sürükleyerek (fare ve parmak) ve oklarla sıralama, yön çevirme, başa ekleme, kurulu hattı düzenleme, kaydet → yenile → devam |
