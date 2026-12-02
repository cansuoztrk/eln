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

Kare döngüsü `GameSession.frame(dt)` içindedir: kamera ve araçlar her karede, şehir
simülasyonu `game.sim.frame(dt)` ile **sabit 10 dakikalık oyun adımlarında** ilerler.
Bir pencere (oyun menüsü, ayarlar, kayıtlar, kontroller …) açıkken zaman durur; yalnızca
türetilmiş durum tazelenir. Tek istisna şehir istatistikleri penceresidir: açıkken zaman
akmaya devam eder, grafikler canlı güncellenir.

## Oyun mantığı — `src/game`

- `world/world.ts` — `World`: tek kaynak durum. Köşe yükseklikleri `(W+1)×(H+1)`
  (`Float32Array`), kare başına zemin türü, ağaç sayısı, yol, bölge ve yapı kimliği tipli
  dizilerde. Deniz seviyesi 0. Kare `(x, z)`; yön 0 = ön cephe +z, 1 = +x, 2 = −z, 3 = −x.
- `world/generator.ts` — tohumdan takımada: ada merkezleri, gürültüyle şekillenen kıyılar,
  bileşenlerden bölgeler (her kare en yakın adanın bölgesine, deniz dahil, Dijkstra ile),
  zemin ve ağaçlar. Aynı tohum + boyut her zaman aynı sonucu verir. Başlangıç adasında yeterli
  düzlük yoksa tohum deterministik biçimde kaydırılarak yeniden denenir.
- `catalog/buildings.ts` — 43 yapı tanımı (Aşama 2: su pompası eklendi): boyut, bedel, bakım, kapasite değerleri, yer
  şartı (`land`, `coast`, `beach` …) ve yükseltmeler.
- `rules/` — yerleştirme (eğim, su, kıyı dolgusu, kumsal, yol erişimi, hafriyat bedeli),
  yollar (L biçimli plan, kaldırma), arazi araçları (fırça, yeni ada).
  Her kural önce **denetler** (önizleme ve imleç kutusu için), sonra **uygular**.
- `economy/` — bütçe, işlem defteri, zorluk ayarları (`balance.ts`).
- `game.ts` — `Game`: eylemler (`placeBuilding`, `buildRoad`, `applyBrush`, `unlockRegion` …)
  ve olay yayıcı. Her değişiklik etkilenen alanı bildiren bir olay yayar: `terrain`
  (köşe dikdörtgeni), `tiles`, `roads`, `buildingAdded/Removed/Changed`, `money`, `region`,
  `changed`.
- `save/serialize.ts` — kayıt biçimi (`ada-save`, sürüm 2). Tipli diziler kopyalanır;
  dosyaya aktarırken base64'e çevrilir. Bozuk ya da uyumsuz kayıt `SaveError` ile anlaşılır
  bir Türkçe iletiyle reddedilir. Sürüm 1 kayıtları (Aşama 1) açılır; simülasyon bölümü
  yoksa şehir varsayılanlarla başlar.
- `rules/networks.ts` — elektrik hattı ve su borusu döşeme/kaldırma kuralları (L biçimli
  güzergâh, suya döşenmez, yapı altında yapının içine alınır, kare bedeli ve yarı iade).

## Şehir simülasyonu — `src/game/sim`

`Game` bir `Simulation` örneği taşır (`game.sim`). Ayrıntılı kurallar ve sayılar:
[`GAME_SYSTEMS.md`](GAME_SYSTEMS.md).

- `Simulation.ts` — sistemleri sırayla çalıştıran koordinatör. Her adım: zaman ilerler;
  saat başında şebekeler ve istihdam çözülür, göç, mutluluk ve ekonomi birikimi işler,
  toplamlar yayımlanır (`simUpdated`); gün başında ay değiştiyse ay sonu hesabı, sonra
  günlük örnek, yayın ve `dayChanged`. Yapı, hat ya da boru değişince durum "kirli"
  işaretlenir ve bir sonraki okumada (`ensureFresh`) zaman geçmeden yeniden türetilir.
- Sistemler (her biri tek bir konudan sorumlu, `CityState` üzerinden konuşur):
  `TimeSystem` (sabit adım, hız, gün uzunluğu), `CitizenSystem` (hane üretimi),
  `PopulationSystem` (taşınma, ayrılma), `EmploymentSystem` (iş eşleştirme),
  `HappinessSystem` (etkenler, yavaş değişim), `EconomySystem` (vergi, gider, ay sonu,
  tahmin), `ElectricitySystem` ve `WaterSystem` (ortak `NetworkSystem`: bileşenler ve
  öncelikli dağıtım), `ServiceCoverageSystem` (yarıçap, kapasite, personel, çevre).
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
- `overlays.ts` — bilgi katmanlarının saf hesabı: kare ve yapı renkleri + sayılı lejant.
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
  - `roads/` — yol karesi başına araziyi izleyen dörtgen; bordür, şerit ve yaya geçidi
    bağlantı maskesine göre gölgelendiricide çizilir.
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

## Oturum ve girdi — `src/session`, `src/input`

- `GameSession.ts` — tek örnek (`session`). Motoru kurar, oyunları açar/kapatır, kaydeder,
  araçları değiştirir, kısayolları işler. Oyunun olaylarını arayüz deposuna (`useUI`)
  aktarır: para, yapı sayısı, keşfedilen adalar, `worldRevision`. Simülasyon yayınlarını
  (`simUpdated`) sürümlü bir anlık görüntüye çevirir (`sim`: toplamlar, vergiler, ay tahmini,
  raporlar, örnekler); bileşenler yalnızca seçtikleri alana abone olur. Ay sonu, bütçe
  uyarısı, kesinti ve göç olaylarını Türkçe bildirime çevirir (aynı tür bildirim kısa
  aralıkla tekrarlanmaz). Açık bilgi katmanını simülasyon sürümü değişince yeniden hesaplar.
- `tools.ts` — araçlar (Seç, İnşa, Yol, Şebeke, Yık, Arazi, Adalar): her biri `hover`,
  `click`, `drag*`, `cancel` uygular; önizlemeyi motora, açıklamayı imleç kutusuna verir.
- `testHook.ts` — yalnızca adres `?test` içerdiğinde kurulan uçtan uca test kancası:
  zamanı oyunun kendi adımlarıyla hızlıca ilerletir, kareyi ekran noktasına çevirir,
  inşa aracının denetimini önceden sorar. Normal oyunda yoktur.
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
- HUD: üst çubukta tarih/saat ve hız (`TopBar`), para, nüfus, mutluluk ve altyapı
  göstergeleri; her biri bir panel açar (`Panels.tsx`: ekonomi, şehir, altyapı). Bilgi
  katmanı menüsü ve lejantı `LayerControls.tsx`; yapı ayrıntılarında çalışma durumu, elektrik,
  su, sakinler, personel ve aylık para (`DetailsPanel.tsx`).
- `StatsDialog.tsx` — şehir istatistikleri (Genel, Ekonomi, Enerji, Su, Hizmetler, Nüfus).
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
- `tests/perf.test.ts` — isteğe bağlı ölçüm (`npm run bench`, Vitest `--mode bench`): üç
  boyutta kent kurar, saat başı adımın ortanca ve en kötü süresini yazar. Normal koşuda
  atlanır; sonuçlar [`GAME_SYSTEMS.md`](GAME_SYSTEMS.md#performans).
- `e2e/smoke.spec.ts` — üretim derlemesinde: yeni oyun → yapı kur → seç → kaydet → sayfayı
  yenile → devam et → aynı oyun ve kamera; konsolda hata olmamalı.
- `e2e/city.spec.ts` — 15 adımlı yaşayan şehir senaryosu. Yapılar, hat ve boru fareyle
  kurulur; zaman önce gerçek saatle 1× akar, ay sonuna kadar beklememek için test kancası
  oyunun kendi adımlarını hızlıca çalıştırır. Harita sabit tohumla üretilir.
- `e2e/layout.spec.ts` — masaüstü (1440×900) ve telefon (390×844): üst çubuk, paneller,
  katman lejantları ve istatistik sekmeleri ekrana sığar, üst üste binmez, yatay taşmaz;
  her durumun ekran görüntüsü test çıktısına yazılır.
