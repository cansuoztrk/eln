# ADA — Mimari

Oyun üç katmana ayrılır: **saf oyun mantığı** (`src/game`), **çizim motoru** (`src/engine`)
ve **arayüz** (`src/ui`). Aralarındaki bağı `src/session` kurar. Simülasyon çizimden
bağımsızdır: oyun mantığı tarayıcı API'si kullanmaz, birim testleri Node'da çalışır.

```
         girdi (fare, dokunma, klavye)
                    │
   src/input ──► src/session/tools ──► Game (src/game) ──olaylar──► Engine (src/engine)
                    │                     │   └─ Simulation (src/game/sim): sabit adımlı şehir
                    │                     │                              │
                    │                     └──olaylar──► GameSession ──► useUI (Zustand) ──► React (src/ui)
                    └──────────── önizleme, imleç kutusu, kaplamalar ───────┘
```

Kare döngüsü `GameSession.frame(dt)` içindedir: kamera, oyuncu araçları (inşa, yol …) ve
haritadaki görsel taşıtlar her karede, şehir simülasyonu `game.sim.frame(dt)` ile **sabit 10
dakikalık oyun adımlarında** ilerler.
Bir pencere (oyun menüsü, ayarlar, kayıtlar, kontroller …) açıkken zaman durur; yalnızca
türetilmiş durum tazelenir. Tek istisna şehir istatistikleri penceresidir: açıkken zaman
akmaya devam eder, grafikler canlı güncellenir.

## Oyun mantığı — `src/game`

- `world/world.ts` — `World`: tek kaynak durum. Köşe yükseklikleri `(W+1)×(H+1)`
  (`Float32Array`), kare başına zemin türü, ağaç sayısı, yol türü (0 yok, 1–5), köprü (tür ve
  eksen), elektrik hattı, su borusu, yüzey rayı (tür, 8 yönlü bağlantı maskesi, ray köprüsü), metro
  tüneli (tür, bağlantı maskesi), bölge ve yapı kimliği tipli dizilerde. Deniz seviyesi 0. Kare `(x, z)`; yön 0 = ön cephe +z, 1 = +x, 2 = −z, 3 = −x.
- `world/generator.ts` — tohumdan takımada: ada merkezleri, gürültüyle şekillenen kıyılar,
  bileşenlerden bölgeler (her kare en yakın adanın bölgesine, deniz dahil, Dijkstra ile),
  zemin ve ağaçlar. Aynı tohum + boyut her zaman aynı sonucu verir. Başlangıç adasında yeterli
  düzlük yoksa tohum deterministik biçimde kaydırılarak yeniden denenir.
- `catalog/buildings.ts` — 55 yapı tanımı (Aşama 2: su pompası; Aşama 4: tramvay, metro,
  demiryolu ve havalimanı yapıları): boyut, bedel, bakım, kapasite değerleri, yer şartı (`land`,
  `coast`, `beach` …), yükseltmeler; istasyonların peron tarafı, aktarma süresi ve saatlik
  kapasitesi, depoların yeri, metro girişinin menzili, havalimanı yapılarının rolü.
- `catalog/transport.ts` — Aşama 3: yol türleri, köprü türleri, ulaşım biçimleri (`MODES`) ve
  hat araçları (`LINE_VEHICLES`).
- `catalog/rail.ts`, `catalog/air.ts` — Aşama 4: ray türleri, ray araçları ve sekiz yönlü bağlantı
  kuralları; uçaklar, harita dışı varışlar ve havalimanı sabitleri. `catalog/availability.ts` hangi
  yapının ve rayın kurulabildiğini ulaşım biçiminin açıklığından türetir.
- `rules/` — yerleştirme (eğim, su, kıyı dolgusu, kumsal, yol erişimi, hafriyat bedeli),
  yollar (L biçimli plan, tür değiştirme, kaldırma), köprüler (`bridges.ts`: düz çizgi, açıklık,
  tabliye yüksekliği), raylar (`rail.ts`: ray, tünel, taksi yolu ve pist; aile, açı, yol üstü geçit,
  ray köprüsü, kaldırma), arazi araçları (fırça, yeni ada).
  Her kural önce **denetler** (önizleme ve imleç kutusu için), sonra **uygular**.
- `economy/` — bütçe, işlem defteri, zorluk ayarları (`balance.ts`).
- `game.ts` — `Game`: eylemler (`placeBuilding`, `buildRoad`, `applyBrush`, `unlockRegion` …)
  ve olay yayıcı. Her değişiklik etkilenen alanı bildiren bir olay yayar: `terrain`
  (köşe dikdörtgeni), `tiles`, `roads`, `buildingAdded/Removed/Changed`, `money`, `region`,
  `changed`.
- `save/serialize.ts` — kayıt biçimi (`ada-save`, sürüm 4). Tipli diziler kopyalanır;
  dosyaya aktarırken base64'e çevrilir. Bozuk ya da uyumsuz kayıt `SaveError` ile anlaşılır
  bir Türkçe iletiyle reddedilir. Sürüm 1–3 kayıtları açılır; eksik bölümler güvenli
  varsayılanla başlar. Alan alan: [`SAVE_FORMAT.md`](SAVE_FORMAT.md).
- `rules/networks.ts` — elektrik hattı ve su borusu döşeme/kaldırma kuralları (L biçimli
  güzergâh, suya döşenmez, yapı altında yapının içine alınır, kare bedeli ve yarı iade).
- `transport/` — Aşama 3'ün saf ulaşım çekirdeği (DOM yok): `RoadGraph` (yol karelerinden
  düğüm/kesim grafiği), `access.ts` (yapının yol giriş noktası), `routing.ts` (süre modelleri,
  A*, hedefe köklü Dijkstra), `TransportNetwork` (grafik, giriş ve ağaç önbellekleri,
  tıkanıklık çarpanları), `accessibility.ts` (ortak erişilebilirlik API'si), `connectivity.ts`
  (yol kaldırma önizlemesi), `lines.ts` (hat tanımı ve çözümü, sefer düzeni), `sea.ts` (deniz yolu
  ızgarası, feribot rotası). Ayrıntı: [`TRANSPORT_SYSTEM.md`](TRANSPORT_SYSTEM.md).
  Aşama 4: `RailNetwork` (ray katmanlarında (kare, yön) durumlarıyla yönlü rota, gerçek hız profili,
  peron ve depo), `railLines.ts` (raylı hat çözümü), `stations.ts` (metro girişleri, aktarma süresi,
  istasyon adı), `airports.ts` (havalimanı kompleksleri), `airLines.ts` (uçuş hattı çözümü),
  `lineDraft.ts` (hat taslağı: sona, araya ve başa durak ekleme, taşıma, yön çevirme). Ayrıntı:
  [`RAIL_AND_AVIATION_SYSTEM.md`](RAIL_AND_AVIATION_SYSTEM.md).

## Şehir simülasyonu — `src/game/sim`

`Game` bir `Simulation` örneği taşır (`game.sim`). Ayrıntılı kurallar ve sayılar:
[`GAME_SYSTEMS.md`](GAME_SYSTEMS.md).

- `Simulation.ts` — sistemleri sırayla çalıştıran koordinatör. Her adım: zaman ilerler;
  saat başında şebekeler ve istihdam çözülür, göç, mutluluk ve ekonomi birikimi işler,
  toplamlar yayımlanır (`simUpdated`); gün başında ay değiştiyse ay sonu hesabı, sonra
  günlük örnek, yayın ve `dayChanged`. Gün dönümünde önce biten günün trafiği kapanır
  (`TrafficSystem.endOfDay`: tıkanıklık çarpanları, günlük özet), hatların bilet geliri ve
  gideri o günün ayına yazılır. Yapı, yol, hat ya da boru değişince durum "kirli" işaretlenir
  ve bir sonraki okumada (`ensureFresh`) zaman geçmeden yeniden türetilir.
- Sistemler (her biri tek bir konudan sorumlu, `CityState` üzerinden konuşur):
  `TimeSystem` (sabit adım, hız, gün uzunluğu), `CitizenSystem` (hane üretimi),
  `PopulationSystem` (taşınma, ayrılma), `EmploymentSystem` (iş eşleştirme),
  `HappinessSystem` (etkenler, yavaş değişim), `EconomySystem` (vergi, gider, ay sonu,
  tahmin), `ElectricitySystem` ve `WaterSystem` (ortak `NetworkSystem`: bileşenler ve
  öncelikli dağıtım), `ServiceCoverageSystem` (yol süresiyle hizmet alanı, kapasite,
  personel, çevre), `TrafficSystem` (yolculuk talebi, ulaşım biçimi seçimi, trafik ataması,
  gün sonu), `TransitSystem` (bütün hat türleri: otobüs, feribot, tramvay, metro, banliyö, hızlı
  tren ve uçuş hatlarının çözümü; tercih profillerine göre durak ağı, aktarma merkezleri, yolcu
  yükü, istasyon kalabalığı, gelir-gider), `AirSystem` (uçuşların günlük tarifesi, pist kuyruğu,
  yolcuların seferlere dağılımı; talep `airDemand.ts`, pano `airBoard.ts`).
  Gün sonunda trafik kapanır, sonra hatların (`settleDay`) ve uçuşların gelir-gideri o günün ayına
  yazılır. İstihdam ve hizmetler yol ağına `game.sim.transport` (`TransportNetwork`) üzerinden,
  raylı hatlar ray ağına `RailNetwork` üzerinden sorar.
- `profile.ts` — katalogdaki bir yapının simülasyon profili (`buildingProfile(def, level)`):
  konut ve iş kapasitesi, elektrik/su üretimi ve talebi, çalışma şartları, öncelik sınıfı,
  hizmet türü, yarıçap, kapasite, aylık bakım ve üretim gideri. Değerler katalogdan türer;
  ayrı bir "simülasyon kataloğu" yoktur. Arayüz katalogdan yalnızca simülasyonun kullandığı
  değerleri gösterir (`ui/format.ts` → `SHOWN_STATS`).
- `CityState.ts`, `state.ts` — haneler, yapı başına simülasyon durumu (`powered`, `watered`,
  `active`, `producing`, `output`, `occupants`, `employees`, `access` …), raporlar, örnekler.
- `events.ts` — tipli olaylar: `hour`, `dayChanged`, `monthEnded`, `monthStarted`,
  `simUpdated`, `speedChanged`, `electricityOutage/Connected`, `waterShortage/Connected`,
  `citizenDeparted`, `budgetWarning`. Sık olaylar saat içinde toplanıp tek olay olur.
- `overlays.ts` — bilgi katmanlarının saf hesabı: kare ve yapı renkleri + sayılı lejant;
  yedi ulaşım katmanı `transportLayers.ts`'te, Aşama 4'ün ağ katmanları (tramvay, metro, banliyö,
  hızlı tren, havalimanı ve uçuş rotaları, yolcu yoğunluğu, aktarma merkezleri) `networkLayers.ts`'te,
  yer altı görünümü `railLayers.ts`'te (ortak parçalar `layerKit.ts`). Tür istatistiklerinin saf
  satırları `transitStats.ts`'te.
- `serialize.ts` — simülasyonun kayıttaki hali (haneler sayı dizisi olarak).
- `rng.ts` — durumu kaydedilen tohumlu üreteç; kayıttan devam eden oyun aynı ilerler.
- `balance.ts` — bütün simülasyon sabitleri tek yerde.

## Çizim motoru — `src/engine`

- `Engine.ts` — sahne, ışık, kamera, katmanlar. Oyunu yalnızca **okur**; oyunun olaylarını
  dinler ve yalnızca etkilenen parçaları günceller. Her karede dünyanın tamamı yeniden
  hesaplanmaz.
- Katmanlar:
  - `terrain/` — 32×32 karelik parçalar; köşe ya da kare değişince yalnızca o parçalar.
  - `water/` — haritanın ötesine uzanan tek düzlem; renk derinlikten, köpük kıyıya
    uzaklıktan, dalgalar gürültüden (doku dosyası yok).
  - `trees/` — parça ve tür başına örneklenmiş (instanced) çizim.
  - `roads/` — yol karesi başına araziyi izleyen dörtgen; yol türüne göre genişlik, şerit
    çizgileri, kaldırım ve bordür, kavşak ve yaya geçidi bağlantı maskesine göre
    gölgelendiricide çizilir (`profile.ts`). Köprüler (`BridgeLayer.ts`, `deck.ts`): kiriş,
    kemer ve asma köprünün tabliyesi, ayakları ve taşıyıcıları kodla kurulur.
  - `rail/` — Aşama 4: raylar, traversler, katener, viyadük ve ray köprüleri (`TrackLayer.ts`),
    pist ve taksi yolu yüzeyi (`airfieldTiles.ts`), yer altı görünümü (`TunnelLayer.ts`), görsel
    trenler: `railFleet.ts` (saf mantık: hat çözümünün ray eğrileri ve hız profili, sefer düzeni),
    `trainModels.ts`, `TrainLayer.ts`.
  - `air/` — Aşama 4: görsel uçaklar: `airFleet.ts` (saf mantık: günün tarifesini ve taksi rotalarını
    ağır çekimde oynatır), `aircraftModels.ts`, `AircraftLayer.ts` (gölgeler, ışıklar).
  - `vehicles/` — görsel taşıtlar: `fleet.ts` (saf mantık: simülasyonun akımlarından ve hat
    çözümlerinden araç doğurur, rotada ilerletir), `paths.ts` (rota kareleri → sağ şeritten
    giden, dönüşleri eğri bir çizgi),
    `models.ts` (kodla kurulan otomobil, taksi, kamyon, acil araçlar, otobüs, feribot),
    `VehicleLayer.ts` (tür başına tek örnekli çizim, uzaklığa göre ayrıntı, gece farları).
    Simülasyonu yalnızca okur.
  - `buildings/` — her yapı tipi için `models/` altında kodla kurulan bir model (ortak
    `kit.ts`: kutu, çatı, pencere ızgarası, silindir …). Aynı tipin kopyaları tohumla
    renk/ayrıntı değiştirir. Dönen parçalar (türbin, dönme dolap) tek örneklenmiş çizim.
  - `networks/` — elektrik direkleri ve telleri (araziyi izleyen sarkık teller), yer altı
    su boruları (yalnızca su katmanında ve şebeke aracında görünür). Yalnızca değişen
    parçalar yeniden kurulur.
  - `overlays/` — yerleştirme hayaleti, kare vurguları, yön okları.
  - Bilgi katmanı: `Engine.setInfoLayer(data)` arazi ve yapı gölgelendiricilerine kare başına
    renk dokusu ve yapı rengi verir; katmanlar arasında yumuşak geçiş yapılır. Katman kapalıyken
doku güncellenmez.
  - `effects/` — inşa/yıkım tozu, yerleşim halkası (önceden ayrılmış havuzlar).
- Gölge haritası yalnızca bir şey değiştiğinde yeniden çizilir (`shadowMap.autoUpdate = false`).
- `camera.ts` — ortografik izometrik kamera: kaydırma ataleti, imlece yakınlaşma, 90°
  döndürme, uçuş; ana menüde yavaş dönüş ve sahne kaydırması.
- `shared.ts` — gölgelendiricilere eklenen ortak parçalar: dünya konumu, bulut gölgesi,
  keşfedilmemiş ada pusu.
- `daylight.ts` — gece-gündüz: oyun saatinden gecenin payı ve alacakaranlığın sıcaklığı
  (gün doğumu 05–07, batımı 18.30–20.30; mevsim yok); ışıklar, yapı pencereleri ve farlar
  bundan beslenir. Yalnızca görünümdür; simülasyon bu eğriyi okumaz.

## Oturum ve girdi — `src/session`, `src/input`

- `GameSession.ts` — tek örnek (`session`). Motoru kurar, oyunları açar/kapatır, kaydeder,
  araçları değiştirir, kısayolları işler. Oyunun olaylarını arayüz deposuna (`useUI`)
  aktarır: para, yapı sayısı, keşfedilen adalar, `worldRevision`. Simülasyon yayınlarını
  (`simUpdated`) sürümlü bir anlık görüntüye çevirir (`sim`: toplamlar, vergiler, ay tahmini,
  raporlar, örnekler); bileşenler yalnızca seçtikleri alana abone olur. Ay sonu, bütçe
  uyarısı, kesinti ve göç olaylarını Türkçe bildirime çevirir (aynı tür bildirim kısa
  aralıkla tekrarlanmaz). Açık bilgi katmanını simülasyon sürümü değişince yeniden hesaplar.
- `tools.ts` — araçlar (Seç, İnşa, Yol, Ray, Hat, Şebeke, Yık, Arazi, Adalar): her biri `hover`,
  `click`, `drag*`, `cancel` uygular; önizlemeyi motora, açıklamayı imleç kutusuna verir. Yol
  aracı yol türünü ve köprü türünü seçer; Ray aracı (inşa menüsündeki ray kartlarından) türü seçip
  iki kare arasında ray, tünel, taksi yolu ya da pist döşer veya kaldırır; Hat aracı durakları
  (feribotta denizdeki ara noktaları) sırayla toplar, hattı önizler ve kurar (raylı ve uçuş
  hattında araç sayısıyla). Metro rayı, metro yapıları ve metro hattı seçilince yer altı görünümü
  kendiliğinden açılır.
- `testHook.ts` — yalnızca adres `?test` içerdiğinde kurulan uçtan uca test kancası:
  zamanı oyunun kendi adımlarıyla hızlıca ilerletir, kareyi ekran noktasına çevirir,
  inşa aracının denetimini önceden sorar; ulaşım senaryosu için kasaba planı
  (`townPlan.ts`), raylı senaryo için yerleşim planı (`railTownPlan.ts`: bütün adımları oyunun bir
  kopyasında dener, her adımdan sonraki dünya sayımlarını yazar), ulaşım, tren, uçak, uçuş ve hesap
  özetleri verir; uçakların görsel oynatımını tarifedeki bir ana taşıyabilir (`seekAircraft`,
  simülasyona dokunmaz). Normal oyunda yoktur.
- `generate.worker.ts` — harita üretimi (100–400 ms) Web Worker'da çalışır, sonuç tipli
  diziler aktarılarak (kopyasız) döner. Worker açılamazsa ana iş parçacığında üretilir.
- `menuScene.ts` — ana menü arkasındaki küçük kasaba gerçek kurallarla kurulur.
- `InputController.ts` — fare, dokunma (tek parmak kaydırma, iki parmakla kıstırma),
  tekerlek; tık/sürükleme eşikleri (fare 5 px, dokunma 10 px). Üzerine gelme bilgisi karede
  en fazla bir kez işlenir.

## Arayüz — `src/ui`, `src/store`

- React 19, durum `useUI` (Zustand). Bileşenler yalnızca seçtikleri alana abone olur;
  kamera hareketi React'i yeniden çizdirmez (mini harita kendi tuvaline motorun kare
  döngüsünde, yalnızca görünüm değişince çizer).
- Yapı küçük resimleri motorda ayrı bir sahnede çizilir, sırayla ve GPU'dan eşzamansız
  okunarak üretilir; önbelleğe alınır.
- `ui/map/worldMap.ts` — mini harita, yeni oyun önizlemesi ve kayıt küçük resmi için kare
  başına bir piksellik harita.
- Bütün metinler Türkçe; bölüm başlıklarındaki İngilizce küçük etiketler bilinçli bir
  süs. Bu etiketler `lang="en"` taşır: sayfa Türkçe olduğundan büyük harfe çevirme aksi
  hâlde "City" → "CİTY" yapar. Sayılara gelen ekler elle yazılmaz, `game/core/turkish.ts`
  okunuşa göre seçer (60'a, 75'e, 40'tan).
- HUD: üst çubukta tarih/saat ve hız (`TopBar`), para, nüfus, mutluluk, altyapı ve ulaşım
  göstergeleri; her biri bir panel açar (`Panels.tsx`: ekonomi, şehir, altyapı;
  `TransportPanels.tsx`: Ulaşım paneli, yol, hat, istasyon, giriş ve depo ayrıntıları; Aşama 4:
  `LineFleet.tsx` araç alımı, `ScheduleFields.tsx` sefer saatleri ve gece seferi,
  `AirLineOptions.tsx` ve `AirPanels.tsx` uçuş hattı, havalimanı ve kalkış/varış panosu,
  `HubInfo.tsx` aktarma merkezi). Telefonda göstergeler şeridi
  sığmazsa kendi hücresinde yatay kayar; lejant ile ayrıntı paneli alttan bir yığındır
  (`.sheet-stack`, masaüstünde kutusuz): açık panel lejantın yerini kaplar, "haritada göster"
  düğmeleri paneli başlığına kadar küçültür (`hud/sheet.ts`) ve lejant onun üstünde görünür. Bilgi katmanı menüsü ve lejantı `LayerControls.tsx`
  (şehir ve ulaşım öbekleri); yapı ayrıntılarında çalışma durumu, yol bağlantısı, elektrik,
  su, sakinler, personel ve aylık para (`DetailsPanel.tsx`). Yol ve hat araçlarının seçenekleri
  `ToolOptions.tsx`'te.
- `StatsDialog.tsx` — şehir istatistikleri (Genel, Ekonomi, Enerji, Su, Hizmetler, Nüfus,
  Ulaşım). Ulaşım sekmesinin alt bölümleri (`TransportStats.tsx`, `ModeStats.tsx`): genel bakış,
  Tramvay, Metro, Banliyö, Hızlı tren, Hava ulaşımı, aktarma merkezleri, toplam yolculuk.
  Grafikler `ui/common/charts.tsx` içinde elle yazılmış SVG'dir (kütüphane yok): tek eksen,
  ince çizgiler, artı imleçli ipucu, her grafiğin tablo görünümü; renkler koyu yüzeyde renk
  körlüğüne karşı denetlenmiş sabit sırayla atanır.

## Kalıcılık — `src/persistence`

- IndexedDB `ada` veritabanı: `games` (tam kayıt) ve `summaries` (liste için özet + küçük
  harita). İkisi tek işlemde yazılır. IndexedDB yoksa bellek içi yedeğe düşülür ve arayüz
  bunu söyler.
- Ayarlar `localStorage` (`ada.settings.v1`); bozuk değerler varsayılana döner.

## Testler

- `tests/game.test.ts` — Aşama 1'in 19 testi: dünya üretimi (belirlenimcilik,
  oynanabilirlik, bölgelerin bütünlüğü), katalog, yerleştirme, kıyı/kumsal yapıları, yollar,
  arazi araçları, ada keşfi, kayıt biçimi; Aşama 2'de bir test eklendi (panelde yalnızca
  simüle edilen değerler).
- Aşama 2 birim testleri: `time`, `population`, `economy`, `electricity`, `water`,
  `services`, `overlays`, `save-v2`, `models`, `turkish` (`tests/helpers.ts` düz, tek adalı
  bir test dünyası kurar). Hangi dosyanın neyi denetlediği: [`GAME_SYSTEMS.md`](GAME_SYSTEMS.md#testler).
- Aşama 3 birim testleri: `transport-graph`, `commute`, `traffic`, `transit`, `ferry`,
  `transport-layers`, `vehicles`, `save-v3` (`tests/helpers.ts` yollu kasaba, otobüs koridoru ve
  iki adalı dünya kurar; `fixtures/` Aşama 1 ve 2 kodunda üretilmiş gerçek kayıtlar).
  Ayrıntı: [`TRANSPORT_SYSTEM.md`](TRANSPORT_SYSTEM.md#testler).
- Aşama 4 birim testleri: `rail`, `trains`, `line-schedule`, `line-editor`, `multimodal`, `air`, `air-lines`,
  `air-ui`, `air-fleet`, `transit-stats`, `network-layers`, `transport-economy`, `save-v4`,
  `save-phase4`, `sort`, `determinism`, `release` (`tests/cities.ts` ölçüm ve iz kentlerine raylı ve
  hava ulaşımı ekler; `fixtures/save-v3.json` Aşama 3 kodunda üretilmiş gerçek kayıt; `release` ana
  menüdeki sürümün `package.json` ile aynı olduğunu denetler). Ayrıntı:
  [`RAIL_AND_AVIATION_SYSTEM.md`](RAIL_AND_AVIATION_SYSTEM.md#testler).
- `tests/perf.test.ts` — isteğe bağlı ölçüm (`npm run bench`, Vitest `--mode bench`): üç
  boyutta kent kurar, saat başı adımın ortanca ve en kötü süresini ve gün sonu adımını ayrı
  yazar. Normal koşuda atlanır; sonuçlar [`GAME_SYSTEMS.md`](GAME_SYSTEMS.md#performans).
- `e2e/smoke.spec.ts` — üretim derlemesinde: yeni oyun → yapı kur → seç → kaydet → sayfayı
  yenile → devam et → aynı oyun ve kamera; konsolda hata olmamalı.
- `e2e/city.spec.ts` — 15 adımlı yaşayan şehir senaryosu. Yapılar, hat, boru ve yol fareyle
  kurulur; zaman önce gerçek saatle 1× akar, ay sonuna kadar beklememek için test kancası
  oyunun kendi adımlarını hızlıca çalıştırır. Mahalle önce yolsuzdur: kimse işe gidemez ve şehir
  paneli işe ulaşamayanları sayısıyla gösterir; evle türbin arasına yol çekilince işe girilir.
  Harita sabit tohumla üretilir.
- `e2e/layout.spec.ts` — masaüstü (1440×900), telefon (390×844) ve küçük telefon (360×740): üst
  çubuk, paneller (Ulaşım dahil), 21 katmanın lejantı, 7 istatistik sekmesi ve Ulaşım sekmesinin
  bütün alt bölümleri, ayrıntı paneli ekrana sığar, üst üste binmez, yatay taşmaz; her düğme
  gerçekten dokunulabilir (başka bir parçanın altında değil), araç çubuğu telefonda kaydırmadan
  sığar; açık bir katmanla ayrıntı paneli birlikteyken (telefonda panel küçültülmüş) lejant panele
  ve çubuklara binmez. Kutular giriş canlandırması
  bitince ölçülür; her durumun ekran görüntüsü test çıktısına yazılır.
- `e2e/transport.spec.ts` — 19 adımlı ulaşım senaryosu (yeni oyun → konutlar → iş merkezi →
  yol ağı → bağlantılar → işe gidiş → hastane → hizmet erişimi → trafik → duraklar → otobüs
  hattı ve hareketi → feribot hattı ve hareketi → istatistikler → kaydet → yenile → devam →
  korunmuş durum). Masaüstünde fareyle, telefonda (390×844) dokunmayla; yerler test kancasının
  kasaba planından (`townPlan.ts`) gelir.
- `e2e/rail.spec.ts` — 29 adımlı raylı sistemler ve havacılık senaryosu (yeni oyun → konutlar →
  iş merkezleri → yol ağı → tramvay rayı, durakları, hattı, araç alımı ve hareketi → metro
  istasyonları, girişi, tüneli, hattı ve treni → istasyonlar arası yolcu → banliyö → hızlı tren ve
  yolculukları → havalimanı, pist, taksi yolları, terminal → uçuş hattı → kalkış ve iniş → türlere
  göre yolculuk → gelir-gider ve ay sonu → gece seferi → kaydet → yenile → devam → korunmuş durum).
  Masaüstünde fareyle, telefonda (390×844) dokunmayla; yerleşim `railTownPlan.ts`'ten gelir, her
  adımdan sonra dünya planın o adımdaki sayımlarıyla karşılaştırılır.
- `e2e/line-editor.spec.ts` — hat düzenleyicisi: düz bir yol ve dört otobüs durağı arayüzden kurulur;
  hat taslağında renk seçilir, durak tutamaktan sürüklenir (masaüstünde fareyle, telefonda gerçek
  dokunma olaylarıyla), oklarla taşınır, yön çevrilir, başa durak eklenir; kurulu hat düzenlenir ve
  kaydet → yenile → devam sonrası sıra ve renk korunur (kancanın `lineDraft()` ve `transport()`'u).
