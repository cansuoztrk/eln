# ADA — Mimari

Oyun üç katmana ayrılır: **saf oyun mantığı** (`src/game`), **çizim motoru** (`src/engine`)
ve **arayüz** (`src/ui`). Aralarındaki bağı `src/session` kurar. Simülasyon çizimden
bağımsızdır: oyun mantığı tarayıcı API'si kullanmaz, birim testleri Node'da çalışır.

```
         girdi (fare, dokunma, klavye)
                    │
   src/input ──► src/session/tools ──► Game (src/game) ──olaylar──► Engine (src/engine)
                    │                     │                              │
                    │                     └──olaylar──► GameSession ──► useUI (Zustand) ──► React (src/ui)
                    └──────────── önizleme, imleç kutusu, kaplamalar ───────┘
```

## Oyun mantığı — `src/game`

- `world/world.ts` — `World`: tek kaynak durum. Köşe yükseklikleri `(W+1)×(H+1)`
  (`Float32Array`), kare başına zemin türü, ağaç sayısı, yol, bölge ve yapı kimliği tipli
  dizilerde. Deniz seviyesi 0. Kare `(x, z)`; yön 0 = ön cephe +z, 1 = +x, 2 = −z, 3 = −x.
- `world/generator.ts` — tohumdan takımada: ada merkezleri, gürültüyle şekillenen kıyılar,
  bileşenlerden bölgeler (her kare en yakın adanın bölgesine, deniz dahil, Dijkstra ile),
  zemin ve ağaçlar. Aynı tohum + boyut her zaman aynı sonucu verir. Başlangıç adasında yeterli
  düzlük yoksa tohum deterministik biçimde kaydırılarak yeniden denenir.
- `catalog/buildings.ts` — 42 yapı tanımı: boyut, bedel, bakım, kapasite değerleri, yer
  şartı (`land`, `coast`, `beach` …) ve yükseltmeler.
- `rules/` — yerleştirme (eğim, su, kıyı dolgusu, kumsal, yol erişimi, hafriyat bedeli),
  yollar (L biçimli plan, kaldırma), arazi araçları (fırça, yeni ada).
  Her kural önce **denetler** (önizleme ve imleç kutusu için), sonra **uygular**.
- `economy/` — bütçe, işlem defteri, zorluk ayarları (`balance.ts`).
- `game.ts` — `Game`: eylemler (`placeBuilding`, `buildRoad`, `applyBrush`, `unlockRegion` …)
  ve olay yayıcı. Her değişiklik etkilenen alanı bildiren bir olay yayar: `terrain`
  (köşe dikdörtgeni), `tiles`, `roads`, `buildingAdded/Removed/Changed`, `money`, `region`,
  `changed`.
- `save/serialize.ts` — kayıt biçimi (`ada-save`, sürüm 1). Tipli diziler kopyalanır;
  dosyaya aktarırken base64'e çevrilir. Bozuk ya da uyumsuz kayıt `SaveError` ile anlaşılır
  bir Türkçe iletiyle reddedilir.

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
  - `overlays/` — yerleştirme hayaleti, kare vurguları, yön okları.
  - `effects/` — inşa/yıkım tozu, yerleşim halkası (önceden ayrılmış havuzlar).
- Gölge haritası yalnızca bir şey değiştiğinde yeniden çizilir (`shadowMap.autoUpdate = false`).
- `camera.ts` — ortografik izometrik kamera: kaydırma ataleti, imlece yakınlaşma, 90°
  döndürme, uçuş; ana menüde yavaş dönüş ve sahne kaydırması.
- `shared.ts` — gölgelendiricilere eklenen ortak parçalar: dünya konumu, bulut gölgesi,
  keşfedilmemiş ada pusu.

## Oturum ve girdi — `src/session`, `src/input`

- `GameSession.ts` — tek örnek (`session`). Motoru kurar, oyunları açar/kapatır, kaydeder,
  araçları değiştirir, kısayolları işler. Oyunun olaylarını arayüz deposuna (`useUI`)
  aktarır: para, yapı sayısı, keşfedilen adalar, `worldRevision`.
- `tools.ts` — araçlar (Seç, İnşa, Yol, Yık, Arazi, Adalar): her biri `hover`, `click`,
  `drag*`, `cancel` uygular; önizlemeyi motora, açıklamayı imleç kutusuna verir.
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
  süs.

## Kalıcılık — `src/persistence`

- IndexedDB `ada` veritabanı: `games` (tam kayıt) ve `summaries` (liste için özet + küçük
  harita). İkisi tek işlemde yazılır. IndexedDB yoksa bellek içi yedeğe düşülür ve arayüz
  bunu söyler.
- Ayarlar `localStorage` (`ada.settings.v1`); bozuk değerler varsayılana döner.

## Testler

- `tests/game.test.ts` — dünya üretimi (belirlenimcilik, oynanabilirlik, bölgelerin
  bütünlüğü), katalog, yerleştirme, kıyı/kumsal yapıları, yollar, arazi araçları, ada
  keşfi, kayıt biçimi.
- `e2e/smoke.spec.ts` — üretim derlemesinde: yeni oyun → yapı kur → seç → kaydet → sayfayı
  yenile → devam et → aynı oyun ve kamera; konsolda hata olmamalı.
