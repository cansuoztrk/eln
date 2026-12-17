# ADA — Ulaşım sistemi

Bu belge yol ağının, rotalamanın, trafiğin, otobüs ve feribot hatlarının, ortak durak ağının ve
görsel araçların **gerçekte nasıl hesaplandığını** ve yeni bir ulaşım türünün nasıl ekleneceğini
anlatır (Aşama 3; Aşama 4'te genişletildi). Tramvay, metro, banliyö treni, hızlı tren ve uçuşlar
aynı durak ağına ve aynı trafik atamasına katılır; kendi kuralları
[`RAIL_AND_AVIATION_SYSTEM.md`](RAIL_AND_AVIATION_SYSTEM.md)'dedir. Sayılar
`src/game/catalog/transport.ts` (yol, köprü, ulaşım biçimi ve araç türleri) ile
`src/game/sim/balance.ts` (`TRANSPORT`, `MODE_CHOICE`, `TRIPS`, `TRAFFIC`, `PROFILES`, `TRANSIT`)
içindedir; buradaki değerler oradan alınmıştır. Bir sayı değişirse bu belge de güncellenir.

Temel ilkeler:

- **Işınlanma yok.** Her yolculuk yol ağında, yürüyerek ya da bir hatla yapılır. Yolu olmayan
  yapı hiçbir yere ulaşmaz; kuş uçuşu mesafe hiçbir hesapta kullanılmaz.
- **Süre, uzaklık değil.** Erişim, iş seçimi, hizmet alanı ve ulaşım biçimi seçimi dakikayla
  ölçülür. Arayüz bir uzaklığı yolculuk süresi diye göstermez.
- **Belirlenimci.** Bütün önbellekler saf işlevlerin sonucudur; kayıttan açılan oyun kesintisiz
  oyunla aynı ilerler (`tests/save-v3.test.ts`).
- **Gösterilen her sayı simülasyondan gelir.** Görsel araçlar simülasyonu değiştirmez.

Ölçek: **1 kare = 100 m** (`TILE_METERS`). Hız km/sa, kapasite yön başına araç/saattir.

## Dosyalar

| Dosya | Görevi |
| --- | --- |
| `src/game/catalog/transport.ts` | Yol türleri, köprü türleri, ulaşım biçimleri (`MODES`), hat araçları (`LINE_VEHICLES`) |
| `src/game/rules/roads.ts`, `rules/bridges.ts` | Yol çizme/türünü değiştirme/kaldırma, köprü planı ve kuralları |
| `src/game/transport/RoadGraph.ts` | Yol karelerinden türetilen grafik: düğümler ve kesimler |
| `src/game/transport/access.ts` | Yapının yol ağına giriş noktası |
| `src/game/transport/routing.ts` | Süre modelleri (`CostModel`), A*, hedefe köklü Dijkstra ağaçları |
| `src/game/transport/TransportNetwork.ts` | Simülasyonun yol ağı yüzü: grafik, giriş ve ağaç önbellekleri, tıkanıklık çarpanları |
| `src/game/transport/accessibility.ts` | Ortak erişilebilirlik API'si (kim kime kaç dakikada ulaşıyor) |
| `src/game/transport/connectivity.ts` | Yol kaldırmanın ağı bölüp bölmediği (önizleme) |
| `src/game/transport/lines.ts` | Hat tanımı ve çözümü (`planLine`): bacaklar, tur süresi, araç sayısı |
| `src/game/transport/sea.ts` | Deniz yolu ızgarası, feribot rotası, terminal iskelesi |
| `src/game/sim/TrafficSystem.ts` | Yolculuk talebi, ulaşım biçimi seçimi, trafik ataması, gün sonu |
| `src/game/sim/TransitSystem.ts` | Hatlar, durak ağı, yolcu yükleri, bilet geliri ve gider |
| `src/game/sim/transportLayers.ts` | Yedi ulaşım bilgi katmanı |
| `src/engine/roads/` | Yol türlerinin ve köprülerin kodla üretilen çizimi |
| `src/engine/vehicles/` | Görsel araç filosu (`fleet.ts`, saf mantık), modeller, örnekli çizim |
| `src/engine/daylight.ts` | Gece-gündüz ışığı (yalnızca görünüm) |
| `src/ui/hud/TransportPanels.tsx`, `ToolOptions.tsx` | Yol ve hat ayrıntıları, Ulaşım paneli, yol/köprü/hat araçları |

## Yol türleri ve köprüler

| Tür | Hız | Şerit/yön | Kapasite/yön | Giriş | Yaya | Bedel/kare | Bakım/kare/ay |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Yerel yol | 30 km/sa | 1 | 600 | var | var | 250 ₺ | 5 ₺ |
| Şehir yolu | 50 km/sa | 1 | 900 | var | var | inşaat bedeli (`BALANCE.roadPerTile`) | 8 ₺ |
| Ana arter | 60 km/sa | 2 | 1.800 | var | var | 900 ₺ | 15 ₺ |
| Geniş bulvar | 70 km/sa | 3 | 2.700 | var | var | 1.500 ₺ | 24 ₺ |
| Otoyol | 100 km/sa | 3 | 4.800 | yok | yok | 2.400 ₺ | 36 ₺ |

- `world.road` karede yol türünü tutar (0 = yol yok). Aşama 1–2 kayıtlarındaki bütün yollar
  1 = şehir yoludur; eski kayıtlar dönüştürülmeden açılır.
- Var olan bir yolun üstünden sürüklemek türünü değiştirir (yükseltmede fark ödenir). Kaldırmada
  bedelin yarısı iade edilir; ağ bölünecekse önizleme hangi yapıların kopacağını söyler
  (`connectivity.ts`; bu bir tahmin değil, yalnızca ağın şeklidir).
- Kavşak gecikmesi üç kollu kavşakta 0,1 dk, dört kollu kavşakta 0,16 dk; yol türünün kavşak
  çarpanıyla ölçeklenir (otoyol 0,25: katlı kavşak).

| Köprü | En büyük açıklık | Bedel/kare | Bakım/kare/ay | Altındaki boşluk |
| --- | --- | --- | --- | --- |
| Kiriş köprü | 8 kare | 2.600 ₺ | 30 ₺ | 0,75 |
| Kemer köprü | 14 kare | 3.800 ₺ | 45 ₺ | 1,1 |
| Asma köprü | 26 kare | 5.600 ₺ | 70 ₺ | 1,6 |

Köprü düz bir çizgidir (yatay ya da dikey), en az üç karedir, iki ucu karadadır ve suyun üstünden
geçer; yapının, başka bir yolun ya da köprünün üstünden geçemez, tabliyesi araziye çarpamaz,
keşfedilmemiş bir bölgenin sularından geçemez. Köprü kareleri `world.bridge`'de tür ve eksenle
saklanır. Köprü yolun parçasıdır (rotalarda ve hizmet erişiminde sayılır) ama giriş vermez.
Altındaki boşluk feribotun geçip geçemeyeceğini belirler (aşağıda).

## Yol grafiği — `RoadGraph`

- **Düğüm:** kavşak (3–4 bağlantı), çıkmaz uç, yol türünün ya da köprünün değiştiği sınır. Kavşaksız
  uzun yollar en çok 12 karelik (`TRANSPORT.maxSectionTiles`, 1,2 km) kesimlere bölünür: trafik
  hacmi ve tıkanıklık kesim başına hesaplandığı için uzun yollar parça parça izlenir.
- **Kesim:** iki düğüm arasındaki kare zinciri; iki yönlüdür (yön 0: A→B). Uzunluk, kapasite,
  serbest akış hızı ve süresi kesim başınadır.
- **Bağlantı:** çizimle aynı kural (`world.roadLink`): bağlı görünmeyen yol grafikte de bağlı değildir.
- Numaralar kare sırasıyla verilir; aynı dünya her zaman aynı grafiği üretir. Grafik yol ya da köprü
  değişince tembelce yeniden kurulur (`TransportNetwork.version` artar); yapı kurmak grafiği
  değiştirmez.

**Giriş noktası** (`access.ts`): yapının çevresindeki (köşesiz) giriş verebilen yol karelerinden
biri. Önce en büyük yol ağına bağlanan kare, sonra ön cephedekiler, sonra ön cephenin ortasına
en yakın olan, en sonda kare numarası seçilir. Otoyol ve köprü giriş vermez.

## Rota bulma — `routing.ts`

- **Süre modeli** (`CostModel`): kesimi bir yönde geçme süresi, kesim içi kısmi süre, kavşak
  gecikmesi ve A* sezgiseli için kare başına en düşük süre. Rotalama yalnızca bu arayüzü bilir:
  - `carCost`: serbest akış süresi × (varsa) dünkü tıkanıklık çarpanı;
  - `vehicleCost(maxKmh)`: hız sınırı araçla kısıtlı (otobüs 45 km/sa);
  - `walkCost`: 80 m/dk, kavşakta 0,05 dk; otoyolda yürünmez.
- **A\*** (`findRoute`): iki giriş noktası arasında en kısa süreli rota; başarısızlık nedenleri
  ayrıdır (başlangıçta yol yok, hedefte yol yok, ayrı ağlar, yol yok).
- **Hedefe köklü Dijkstra ağacı** (`buildTree`): bir hedefe bütün kaynaklardan en kısa süreler
  tek seferde bulunur; trafik ataması ve erişim hesapları bunu kullanır. Ağaçlar
  `TransportNetwork`'te bellek sınırlı (24 MB) önbellekte tutulur; grafik ya da çarpanlar
  değişince geçersiz olur. Önbellek boşken de doluyken de sonuç aynıdır.

## Ortak erişilebilirlik API'si — `accessibility.ts`

Hizmetler, duraklar ve iş eşleştirmesi "kim kime kaç dakikada ulaşıyor" sorusunu buradan sorar:
`reachFrom`, `reachFromBuilding` (bir kökten süre sınırı içindeki yapılar), `nearestField` ve
`fieldTime` (birçok kaynağa en yakın süre alanı), `roadTilesWithin`.

- **Hizmet alanı:** katalogdaki yarıçap bir süre sınırına çevrilir:
  sınır (dk) = yarıçap × 100 m × 1,3 ÷ 500 m/dk (18 karelik hastane ≈ 4,7 dk). Süre serbest akışta
  otomobil süresidir. Sınırın %60'ına kadar erişim tamdır, sınırda yarıya iner.
- Kapasite ve personel bu sonucun üstüne `ServiceCoverageSystem`'de eklenir (Aşama 2 kuralları).
- Feribot hizmet erişimine (acil hizmetler dahil) hiçbir zaman sayılmaz; köprü sayılır.

## Yolculuklar ve trafik — `TrafficSystem`

**Talep** kentin gerçek durumundan üretilir:

| Amaç | Kaynağı |
| --- | --- |
| İşe gidiş | hanelerin işleri (`EmploymentSystem`) |
| Okul | okul çağındaki çocuklar ve öğrenciler; okul kapasitesine göre en yakın okul (≤ 45 dk) |
| Hastane | kişi başına günlük 0,012 olasılık, hastanenin hasta kapasitesiyle sınırlı (≤ 60 dk) |
| Alışveriş, eğlence | kişi başına günde 0,3 ve 0,18; çekim modeli (ziyaretçi kapasitesi × e^(−0,08 × süre), en iyi 5 hedef; ≤ 30 ve 45 dk) |
| Turist gezisi | oteldeki turist başına günde 1,5 gezi |
| Ticari araç | ticaret/ofis işi başına 0,05 servis aracı, sanayi işi başına 0,12 yük aracı (≤ 40 dk) |
| Hizmet aracı | polis başına 8, itfaiye başına 3 devriye; ambulans; çöp kamyonu |

**Ulaşım biçimi seçimi:** her kişi yolculuğu yürüme, otomobil (hanenin otomobili varsa), taksi ve
toplu taşıma arasında genelleştirilmiş maliyetle (logit, θ = 0,08/dk) bölünür. Aşama 4'ten beri her
amacın yolcuları üç **tercih profiline** bölünür ("Zamanı değerli", "Tutumlu", "Rahatına düşkün";
`TRAVELERS`) ve para tutarları profilin zaman değeriyle dakikaya çevrilir (dengeli yolcu 0,15 ₺/dk):

- otomobil sahipliği hane türüne göre: aile 0,85, genç yetişkin 0,6, öğrenci 0,25, emekli 0,55;
- otomobil: yol süresi + 2 dk park + km başına 0,135 ₺ işletme gideri;
- taksi: 5 dk bekleme + 1,8 ₺ açılış + km başına 1,2 ₺;
- toplu taşıma: duraklara yürüme + bekleme (sefer aralığının yarısı) + 2 dk biniş + yolculuk +
  aktarma başına 5 dk + her binişte bilet + kalabalık cezası; bekleme, yürüme, aktarma ve kalabalık
  profilin ağırlıklarıyla, yolculuk hat türünün konforu ve güvenilirliğiyle algılanır; en çok 120 dk;
- yürüme en çok 50 dk; araç başına yolcu: işe gidiş 1,15, okul 1,4, diğer 1,5.

Profillerin değerleri ve hat türlerinin konforu:
[`RAIL_AND_AVIATION_SYSTEM.md`](RAIL_AND_AVIATION_SYSTEM.md#yolcular--tercih-profilleri-ve-çok-türlü-yolculuk).

**Atama:** araç yolculukları hedefe köklü en kısa yol ağaçları üzerinde **çok yollu (Dial,
θ = 0,5)** yüklenir: paralel yollar trafiği paylaşır. Günlük hacim saatlik yolculuk profilleriyle
saatlere bölünür (işe gidiş zirvesi 07–09, dönüş 16–19). Otobüsler yolda sefer başına 2,5 binek
otomobil eşdeğeri sayılır. Süre **BPR** formülüyle uzar: t = t₀ × (1 + 0,15 × (hacim/kapasite)⁴),
en çok 6 katı. Düzeyler: akıcı < 0,6 ≤ yoğun < 0,85 ≤ sıkışık < 1 ≤ tıkalı.

**Gün sonu:** o anki durumdan yeniden hesaplanan atamadan her kesimin günlük tıkanıklık çarpanı
çıkar, dünküyle yarı yarıya harmanlanır ve 0,05 adıma yuvarlanır (küçük oynamalar rotaları
değiştirmez); ertesi günün otomobil rotaları ve iş eşleştirmesi bu çarpanları kullanır. Günlük
özet 30 gün saklanır (istatistik grafikleri). Gösterilen atama yol, yapı ya da hat değişince
hemen, aksi hâlde en geç 3 saatte bir yenilenir; kalıcı sonuçlar (çarpanlar, hat geliri, geçmiş)
yalnızca gün sonunda yazılır. Kaydet → yükle → devam bu yüzden kesintisiz oyunla aynıdır.

**İş eşleştirmesi** (`EmploymentSystem`): her çalışan, çalışır durumdaki iş yerlerinden yolculuk
süresi en kısa olan boş işe yerleşir: yol ağında otomobil süresi (dünün tıkanıklığıyla) ya da
hatla kapıdan kapıya süre, hangisi kısaysa; en çok 60 dk (`TRANSPORT.maxCommuteMinutes`). Yolu
olmayan evden kimse işe gidemez. Eşleştirme yalnızca bir şey değişince yeniden yapılır.

## Otobüs — `TransitSystem`, `lines.ts`

- Durak yapısı: otobüs durağı (`bus_stop`). Hat aracında durakları sırayla seç; hat 2–24 duraklı,
  gidiş-dönüş ya da (en az üç durakla) halka. En çok 40 hat. Taslakta (Aşama 4) durak araya ya da
  başa eklenir, sürükleyerek ya da oklarla sıralanır, yön çevrilir, hat rengi seçilir (`lineDraft.ts`;
  ayrıntı `RAIL_AND_AVIATION_SYSTEM.md` → Raylı hat).
- Sefer aralığı 5, 10, 15, 20, 30, 45, 60 dk (otobüste varsayılan 10). Seferler varsayılan olarak
  06.00–23.00; Aşama 4'ten beri ilk ve son sefer saati hat başına seçilir, gece seferi isteğe bağlıdır.
- Araç: 70 yolcu, 45 km/sa, durakta 0,5 dk, günlük 70 ₺ işletme gideri.
- **Çözüm** (`planLine`): her bacak duraklarının giriş noktaları arasında yol ağındaki en hızlı
  rotadır (otobüs süre modeli, dünkü tıkanıklıkla). Tur süresi = bacaklar + durak bekleme; gereken
  araç = tur süresi ÷ sefer aralığı (yukarı yuvarlanır). Hat çözülemezse (yol yok, durak yıkılmış,
  ayrı ağlar) nedeni panelde yazar ve hat çalışmaz; kayıttaki tanım silinmez.
- **Durak ağı:** durağın yürüme alanı katalog yarıçapından gelir: yarıçap × 100 m × 1,3 ÷ 80 m/dk
  (6 karelik otobüs durağı ≈ 9,8 dk). İki durak arasında en çok 6 dk yürüyerek aktarma yapılır.
- **Kapasite:** saatlik kapasite = araç kapasitesi × (60 ÷ sefer aralığı); sefer saatleri ve
  kapasite aşılmaz, binemeyen yolcu ayrıca sayılır. Kapasitesi aşılan hatta ertesi gün bekleme
  cezası artar (aşım oranı × 15 dk).
- **Bilet:** varsayılan 1 ₺ (en çok 5 ₺, 0,25 adım), Ulaşım panelinden ayarlanır.

## Feribot — `sea.ts`

- Durak yapısı: feribot terminali (`ferry_terminal`): arka sırası karada, önü yeterince derin
  denizde olan kıyı yapısı; iskelesi önündeki en çok üç sıra içinde aranır.
- **Deniz yolu** (`SeaGrid`): feribot yalnızca ortalaması −0,06'dan derin su karelerinden geçer;
  kara, kıyıdaki sığ kareler, yapılar ve altından geçilemeyecek kadar alçak köprüler geçilmez.
  Feribotun suyun üstündeki yüksekliği 1: kiriş köprünün (0,75) altından geçemez, kemer (1,1) ve
  asma köprünün (1,6) altından geçer. Rota 8 yönlü A*'dır (köşe kesmez).
- Oyuncu iki terminal arasında denize tıklayarak **ara noktalar** ekler (kıyıyı dolaşmak ya da bir
  köprünün altından geçmek için); feribot hiçbir zaman karadan geçmez.
- Araç: 250 yolcu, 28 km/sa, terminalde 4 dk, günlük 260 ₺; sefer aralığı varsayılan 20 dk;
  bilet varsayılan 2 ₺ (en çok 8 ₺).
- Yol ağı bir adadan ötekine ulaşmaz; feribot ulaşır: iş eşleştirmesi ve yolculuklar adalar
  arasında feribotla yapılabilir.

## Ekonomi

- Yapım: yol ve köprü bedeli kare başınadır; yol türü yükseltmesinde fark ödenir.
- Aylık bakım: yol ve köprü kare başına türüne göre (tablolar yukarıda).
- Hatlar: her gün sonunda o günün yolcularından bilet geliri ve araç × günlük gider hesaplanır;
  ay boyunca birikir ve ay sonunda kalem kalem kasaya işlenir: "Otobüs biletleri", "Feribot
  biletleri", "Otobüs işletmesi", "Feribot işletmesi". Yol bakımı, köprü bakımı ve "Durak ve
  terminal bakımı" (otobüs durağı, feribot terminali) ayrı kalemlerdir; liman ticari bir iş yeri
  olarak "Bakım giderleri"ne yazılır. Raylı ve hava yapılarının bakımı Aşama 4'ten beri kendi
  türünün altyapı kalemine yazılır (Aşama 3'te "Ulaşım altyapısı"ydı; eski aylar raporda durur). Hat ayrıntısı, Ulaşım paneli ve istatistiklerin Ulaşım sekmesi
  dünkü değerleri gösterir; ilk gün sonundan önce "ilk gün bekleniyor" yazar.

## Bilgi katmanları ve arayüz

Yedi ulaşım katmanı (`transportLayers.ts`), her biri sayılı lejantla: **Yol ağı** (türler ve
köprüler, km), **Yol bağlantıları** (ana ağ ve ayrı parçalar), **Trafik yoğunluğu** (o saatin
akım/kapasite düzeyi; Okabe–Ito renkleri ve işaretler), **Yol erişilebilirliği** (girişi olan ve
olmayan yapılar), **Otobüs hatları**, **Feribot hatları**, **Hizmet erişim süreleri** (konuttan
en yakın çalışan hizmet yapısına yol üzerinden süre; bir yapı seçilirse yalnızca onun ulaştıkları).

Paneller: yol ayrıntısı (tür, uzunluk, kapasite, saatin iki yön trafiği, hız, gecikme), hat
ayrıntısı (tur, araç, günlük sefer, bacaklar, dünkü yolcu/gelir/gider), Ulaşım paneli (bugünkü
yolculuklar, biçimlere göre dağılım, yoldaki araç, hat listesi, bilet ücretleri), istatistik
penceresinin Ulaşım sekmesi (30 günlük grafikler, en yoğun yollar, hat tablosu, karşılanamayan
yolculuklar). Yapı ayrıntısında yol bağlantısı ve hizmet yapılarında ulaştığı konut sayısı yazar.

## Görsel araçlar ve gece-gündüz — `src/engine/vehicles`, `daylight.ts`

- Araçlar simülasyonun verisinden doğar: yol araçları trafik atamasının akımlarından (kaynak →
  hedef, kategori, o saatin gidiş/dönüş payı) üretilir ve rota motorunun verdiği güzergâhı izler;
  hız yol türünün hız sınırı ve o saatteki tıkanıklıkla belirlenir. Otobüs ve feribotlar hattın
  çözümünden sefer düzeniyle konumlanır; sefer saatleri dışında çekilir.
- **Ağır çekim:** oyun saati 1× hızda görsel saniyede yaklaşık 4,8 dakika ilerlerken araçlar
  0,132 oyun dakikası ilerler (`GAME_MINUTES_PER_SECOND`). Doğma hızı ve yolculuk süresi aynı
  oranda ölçeklendiği için yoldaki araç yoğunluğu korunur: ekrandaki her araç simülasyonun o
  saatte yolda saydığı bir araçtır (`VEHICLES_PER_SPRITE = 1`). Aynı anda en çok 700 araç (ekranın kısa
  kenarı 600 pikselden azsa 280) çizilir. Uzaktan bakınca (görüş 48 kareden geniş) araçlar sade
  kutulara döner; 100 kareden genişte otomobiller gizlenir, otobüs ve feribotlar sade biçimde kalır.
- Türler: otomobil, taksi, servis aracı, kamyon, polis, itfaiye, ambulans, çöp kamyonu, otobüs,
  feribot. Bütün modeller kodla üretilir ve örnekli (instanced) çizilir; gece farlar yanar.
- Ayarlar → **Araçlar** kapatılırsa görsel araçlar çizilmez; simülasyon değişmez.
- **Gece-gündüz yalnızca görünümdür:** gün doğumu 05–07, gün batımı 18.30–20.30; simülasyon
  ışık eğrisini hiç okumaz.

## Kayıt — sürüm 3 (Aşama 4'te sürüm 4)

Kayda yalnızca **kaynak veri** yazılır: yol türleri (`world.road`, 1–5), köprüler (`world.bridge`),
hat tanımları (duraklar, ara deniz noktaları, düzen, sefer aralığı, ad, renk), sıradaki hat
numarası, bilet ücretleri, kalabalık cezaları, hatların dünkü değerleri, yumuşatılmış tıkanıklık
çarpanları ve 30 günlük trafik geçmişi (`sim.transit`, `sim.traffic`).

Grafik, kesimler, kavşaklar, giriş noktaları, rota ağaçları, deniz ızgarası, hat çözümleri ve
trafik ataması kayda yazılmaz: kayıttaki dünyadan belirlenimci olarak yeniden türetilir (böylece
kayıt bozulamaz ve dünya ile çelişemez). Yükleme bilinmeyen yol türünü şehir yoluna çevirir, yolsuz
ya da bilinmeyen türdeki köprüyü siler. Sürüm 1 ve 2 kayıtları açılır: hat yoktur, bütün yollar
şehir yoludur. Sürüm 4 rayları, tünelleri, raylı ve uçuş hatlarını, sefer saatlerini, istasyon
kayıtlarını ve son günün uçuşlarını ekler. Ayrıntı: [`SAVE_FORMAT.md`](SAVE_FORMAT.md).

## Ortak ulaşım API'si

- **`MODES`** (`catalog/transport.ts`): her ulaşım biçiminin adı, türü (`foot`, `private`, `line`),
  altyapısı (`road`, `sea`, `rail`, `air`), durak yapıları ve rengi. Bugün yürüme, otomobil, taksi,
  otobüs, feribot, tramvay, metro, banliyö treni, hızlı tren ve hava yolu `available: true`; deniz
  otobüsü tanımlıdır ama `available: false`'tur (arayüzde görünmez, hiçbir hesapta yoktur).
- **`CostModel`** (`routing.ts`): yol ağı üzerinde yeni bir biçim yeni bir süre modeliyle gelir.
- **Hat:** `LineModeId`, `LINE_VEHICLES` (kapasite, hız, durakta bekleme, günlük gider, yoldaki
  otomobil eşdeğeri, suyun üstündeki yükseklik), `planLine(line, ctx) → LinePlan` (bacaklar, tur
  süresi, araç sayısı, sorunlar). Durak ağı, yolcu yükü, gelir ve gider biçimden bağımsızdır.
- **`TransitAccess`** (`EmploymentSystem`): iş eşleştirmesinin toplu taşımaya sorduğu iki soru
  (süre sınırı içindeki adaylar, iki yapı arasında bağlantı var mı).
- **Erişilebilirlik** (`accessibility.ts`): hizmetlerin, durakların ve iş eşleştirmesinin ortak dili.

## Yeni bir ulaşım türü eklemek

Aşama 4'te tramvay, metro, banliyö, hızlı tren ve uçuşlar bu adımlarla geldi: ray ayrı bir dünya
katmanı (`world.track`, `world.tunnel`) ve ondan türetilen yönlü bir grafiktir (`RailNetwork`); uçuş
hattı taksi yolu ağını aynı grafikle kullanır. Yeni bir raylı araç ya da ray türü çoğunlukla
`catalog/rail.ts`'e bir satırdır; ayrıntı [`RAIL_AND_AVIATION_SYSTEM.md`](RAIL_AND_AVIATION_SYSTEM.md).
Aşağıdaki adımlar yeni bir biçim (ör. deniz otobüsü ya da teleferik) içindir.

1. **Katalog:** `MODES`'taki satırı `available: true` yap; `LineModeId`'ye ve `LINE_VEHICLES`'a
   aracı ekle; durak yapısını yapı kataloğuna (kategori `transport`) ve kodla modelini
   `src/engine/buildings`'e ekle.
2. **Altyapı:** yol üstünde çalışacaksa (tramvay) yeni bir süre modeli yeterlidir. Ayrı bir
   altyapıysa (ray) dünyaya yeni bir katman (`world.road` gibi) ve ondan türetilen bir grafik ekle;
   `RoadGraph`'ın düğüm/kesim yapısı ve `routing.ts`'in `CostModel` arayüzü aynen kullanılabilir.
3. **Hat çözümü:** `planLine`'a yeni biçimin bacak hesabını ekle (yolda `vehicleCost`, denizde
   `SeaGrid` gibi); `isStopFor` yeni durak yapısını tanısın.
4. **Simülasyon:** durak ağı, bekleme, biniş/aktarma cezaları, kapasite, gelir ve gider kendiliğinden
   çalışır; ulaşım biçimi seçimi toplu taşımayı tek biçim olarak görür. Gerekirse `MODE_CHOICE`'a
   biçime özgü bir sabit ekle.
5. **Kayıt:** yeni bir dünya katmanı ya da kayda giren durum varsa `SAVE_VERSION`'ı artır, eski
   sürümler için güvenli varsayılan yaz ve `tests/save-v3.test.ts` benzeri bir test ekle.
6. **Görünüm:** altyapının çizimi (`src/engine/`), araç modeli (`vehicles/models.ts`) ve filoda bir
   tür (`fleet.ts`); bilgi katmanı (`transportLayers.ts`); hat aracında biçim düğmesi, paneller,
   yardım metni.
7. **Test:** grafik/çözüm/atama birim testleri ve uçtan uca senaryo; `npm run bench` ile ölçüm.

Gelecek istekler için başlangıç noktaları:

| İstek | Nereden başlanır |
| --- | --- |
| Yeni bir tren ya da tramvay aracı | `RAIL_VEHICLES` satırı (raylar, vagon, kapasite, hız, ivme, bedel) ve `trainModels.ts`'te görünüşü |
| Yeni bir uçak ya da harita dışı varış | `AIRCRAFT` ve `VIRTUAL_DESTINATIONS` satırları, `aircraftModels.ts` |
| Raylı sinyalizasyon (blok kesimler) | `RailNetwork` durumları ve `railFleet.ts`; bugün tek hat kesimi en kısa aralığı uzatır |
| Taksi sistemini geliştirmek | taksi bugün biçim seçiminde var (`MODE_CHOICE.taxi*`) ve araç olarak çiziliyor; filo/durak yok |
| Trafik ışıkları | `CostModel.delay` (kavşak gecikmesi) ve `TRANSPORT.junctionDelay*` |
| Otoyol sistemi | otoyol türü var (giriş ve yaya yok); bağlantı rampası ve katlı kavşak yok |
| Yük taşımacılığı | servis ve yük aracı talebi var (`TRIPS.vansPerJob`, `trucksPerIndustryJob`); yük ekonomisi yok |
| Yeni feribot tipleri | `LINE_VEHICLES.ferry`; `MODES.seaBus` tanımlı ama kapalı |
| Üniversitelerin toplu taşıma talebi | okul amacı (`PURPOSES`), öğrenci haneleri ve `MODE_CHOICE` sabitleri |

## Testler

| Dosya | Denetlediği |
| --- | --- |
| `tests/transport-graph.test.ts` | yol türleri ve bedelleri, grafik (düğüm, kesim, bileşen), köprüler, giriş noktaları, A* ve Dijkstra ağaçlarının eşitliği, kapanan yolda başka rota, yürümede otoyol kuralı, tıkanıklık çarpanı |
| `tests/commute.test.ts` | yolla en kısa süredeki işe yerleşme, iş kapasitesi, yol kopunca işi bırakma, işe ulaşamayanların sayımı (göçle gelenler dahil), 60 dakika sınırı |
| `tests/services.test.ts` | hizmet erişiminin yol süresiyle ölçülmesi, yolsuz konut, karşı yakaya ancak köprüyle ulaşım (Aşama 2 testleri yol kuralına uyarlandı) |
| `tests/traffic.test.ts` | gerçek hanelerden yolculuk talebi, BPR, Dial ataması (eşit ve yavaş yolun payı), gün sonu tıkanıklık çarpanları, belirlenimcilik, yol ayrıntısı ve en yoğun yollar |
| `tests/transit.test.ts` | otobüs hattı çözümü, yol üzerinden güzergâh, tur süresi ve araç sayısı, kapasite ve sefer saatleri, biçim seçimi (otobüs otomobil ve taksi seferini azaltır, ücret artınca binen azalır), gelir-gider, yıkılan durak |
| `tests/ferry.test.ts` | deniz yolu, ara noktalar, köprü altından geçiş, feribotla adalar arası işe gidiş, acil hizmete sayılmaması |
| `tests/transport-layers.test.ts` | ulaşım katmanlarının lejant sayıları gerçek durumla aynı |
| `tests/vehicles.test.ts` | görsel filo: şeritler ve dönüşler, akımdan doğan araçlar, duraklatınca durma, otobüs ve feribot konumları, sefer saatleri, hız sınırı, gece-gündüz, farlar |
| `tests/save-v3.test.ts` | sürüm 3 kayıt-yükleme eşitliği, sürüm 2 ve 1 kayıtları |
| `e2e/transport.spec.ts` | 19 adımlı ulaşım senaryosu, masaüstünde fareyle, telefonda dokunmayla |
