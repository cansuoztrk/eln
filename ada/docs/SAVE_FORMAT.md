# Kayıt biçimi

ADA'nın kaydı tek bir nesnedir (`SaveGame`, `src/game/save/serialize.ts`). Aynı nesne iki yerde
yaşar:

- **Tarayıcıda:** IndexedDB, veritabanı `ada` (şema sürümü 1), iki depo: `games` (tam kayıt) ve
  `summaries` (menüdeki kart: ad, tarih, para, nüfus, küçük önizleme). IndexedDB yoksa (ör. bazı
  gizli pencereler) kayıtlar yalnızca bellekte tutulur ve arayüz bunu söyler (`isMemoryOnly`).
- **Dosyada:** "Dosyaya aktar" kaydı taşınabilir bir JSON metnine çevirir (`exportSave`); tipli
  diziler `{ type, data }` biçiminde base64 olarak yazılır. "Dosyadan al" (`importSave` +
  `deserializeGame`) dosyayı önce tam doğrular, sonra **yeni bir kimlikle** yazar; var olan bir
  kaydın üzerine asla yazmaz. 40 MB'tan büyük dosya reddedilir.

Kaydı yazan yollar: elle kaydet (üst çubuk), otomatik kayıt (Ayarlar: kapalı, 1, 2, 5, 10 dk;
varsayılan 2 dk; açıkken sekme arka plana geçince de değişiklik varsa kaydeder), oyundan çıkarken
kaydedilmemiş değişiklik (otomatik kayıt açıksa kendiliğinden, kapalıysa oyuncuya sorarak) ve
"Kopyasını kaydet" (yeni kimlik, yeni ad).

## Sürümler

| Sürüm | Aşama | Eklenenler |
| --- | --- | --- |
| 1 | Aşama 1 | Harita (yükseklik, zemin, ağaç, bölge), yapılar, yollar (`road` 0/1), bütçe ve hesap dökümü, kamera |
| 2 | Aşama 2 | `world.power`, `world.pipes` (hat ve boru katmanları), `sim` (zaman, haneler, vergiler, su deposu, aylık hesap, raporlar, günlük örnekler) |
| 3 | Aşama 3 | Yol türleri (`road` 1–5), `world.bridge`, `sim.transit` (hatlar, ücretler, kalabalık, hatların son günü), `sim.traffic` (tıkanıklık çarpanları, trafik geçmişi), aylık hesapta ulaşım kalemleri |

`SAVE_VERSION = 3`. Oyun her zaman en yeni sürümü yazar; eski sürümleri okur. Kayıt sürümü
oyununkinden yeniyse ("daha yeni bir sürümle yapılmış") açılmaz, kayıt da silinmez.

## Üst düzey alanlar

| Alan | Tür | Not |
| --- | --- | --- |
| `format` | `"ada-save"` | Başka bir şey ise "Bu bir ADA kaydı değil." |
| `version` | sayı | 1, 2 ya da 3 |
| `savedAt` | ms (Unix) | Gerçek zaman |
| `meta` | `GameMeta` | `id`, `name`, `seed`, `size` (`small`/`medium`/`large`), `difficulty`, `createdAt`, `playTimeSec` |
| `world` | `SaveWorld` | Aşağıda |
| `economy` | `EconomyState` | `money`, `unlimited`, `ledger` (inşaat/yıkım/ay sonu kayıtları), `spent`, `refunded`, `nextTxId`, `income`, `expense` |
| `camera` | `{ x, z, viewSize, azimuth }` ya da `null` | Çizim motorundan bağımsız sade veri |
| `sim` | `SimSaveState` | Sürüm 2'den beri; sürüm 1'de yoktur |

## `world`

Kare dizileri satır satır (`z * width + x`), boyları `width × height`; yükseklik köşe başınadır.

| Alan | Tür | Anlamı |
| --- | --- | --- |
| `width`, `height`, `seed` | sayı | 32–512 arası boyut |
| `heights` | `Float32Array`, `(w+1)(h+1)` | Köşe yükseklikleri |
| `terrain` | `Uint8Array` | Zemin türü |
| `treeCount`, `treeKind` | `Uint8Array` | Ağaç sayısı ve türü |
| `road` | `Uint8Array` | 0 yok; 1 şehir yolu, 2 yerel yol, 3 ana arter, 4 geniş bulvar, 5 otoyol (sürüm 1–2'de her yol 1'dir) |
| `bridge` | `Uint8Array` (sürüm 3) | 0 köprü yok; aksi hâlde `(tür << 1) \| eksen` — tür 1 kiriş, 2 kemer, 3 asma; eksen 0 doğu–batı, 1 kuzey–güney. Köprü karesinde `road` da doludur |
| `power`, `pipes` | `Uint8Array` (sürüm 2) | Elektrik hattı, su borusu |
| `region` | `Uint8Array` | Karenin adası (bölge dizini) |
| `regions` | dizi | `name`, `biome`, `unlocked`, `unlockCost`, `cx`, `cz`, `isStart` |
| `buildings` | dizi | `id`, `defId`, `x`, `z`, `rot`, `w`, `d`, `level`, `baseHeight`, `seed`, `spent`, `serial` |
| `nextBuildingId`, `buildSerial` | sayı | Kimlik sayaçları |

## `sim` (`src/game/sim/serialize.ts`)

| Alan | Anlamı |
| --- | --- |
| `minutes`, `speed` | 1 Ocak 2026 00.00'dan beri oyun dakikası (10'un katı), hız (0 duraklatılmış … 3) |
| `rng` | `SimRng` durumu (belirlenimcilik için) |
| `nextHouseholdId`, `households` | Haneler sayı dizisi olarak: `[id, tür, konut, kişi, çocuk, genç, öğrenci, çalışan, eğitim, mutluluk, huzursuzluk, taşınma dakikası, ...işyerleri]` |
| `storage` | `[yapı kimliği, depodaki su]` (yalnızca dolu depolar) |
| `taxes` | `{ residential, commercial }` |
| `account` | Bu ayın hesabı; sürüm 3 kalemleri: `busFares`, `ferryFares`, `roadUpkeep`, `bridgeUpkeep`, `busOperating`, `ferryOperating`, `stationUpkeep`, `transportInfra` (eski kayıtta 0) |
| `reports`, `samples` | Ay sonu raporları ve günlük örnekler (sınırlı sayıda; en eskiler düşer) |
| `arrivalsByDay`, `departuresByDay`, `arrivalCredit`, `pendingArrival`, `lastBudgetWarningMonth` | Göç ve uyarı durumu |
| `transit` | Sürüm 3, aşağıda |
| `traffic` | Sürüm 3, aşağıda |

### `sim.transit` (`TransitSaveState`)

| Alan | Anlamı |
| --- | --- |
| `lines` | Oyuncunun tanımladığı hatlar: `id`, `mode` (`bus`/`ferry`), `name` (en çok 40 karakter), `stops` (durak yapılarının kimlikleri, sırayla; en çok 24), `loop` (halka ya da gidiş-dönüş), `headway` (dk; 5, 10, 15, 20, 30, 45 ya da 60 — en yakın seçeneğe çekilir), `waypoints` (feribot: ileri bacak başına ara deniz kareleri; otobüste boş), `color` |
| `nextLineId` | Kimlik sayacı |
| `fares` | `{ bus, ferry }` bilet ücreti (₺; en çok 5 ve 8) |
| `crowding` | `[hat kimliği, kalabalık cezası (dk)]` — dünkü yük/kapasiteden gelen ceza; yolcu seçimini etkiler |
| `lastDay` | `[hat kimliği, { riders, carried, unserved, revenue, cost, peak }]` — panellerdeki "son gün" değerleri |

### `sim.traffic` (`TrafficSaveState`)

| Alan | Anlamı |
| --- | --- |
| `factors` | `[kesim anahtarı × 2 + yön, çarpan]` — yumuşatılmış günlük tıkanıklık çarpanları (yalnızca 1'den büyükler; en çok 6). Rotalar bunlarla hesaplanır |
| `history` | Son 30 günün trafik özeti: `t`, `walk`, `car`, `taxi`, `transit`, `vehicleTrips`, `busRuns`, `avgMinutes`, `vehicleKm`, `avgSpeed`, `congested`, `busRiders`, `ferryRiders` |

## Kayda girmeyenler (her yüklemede yeniden kurulur)

Kayıt yalnızca oyuncunun kararlarını ve geri hesaplanamayan geçmişi taşır. Şunlar yazılmaz,
yüklemede dünyadan ve kayıttaki durumdan yeniden hesaplanır:

- yol çizgesi (düğüm, kesim, kavşak), yapıların yol giriş noktaları, kesim anahtarları;
- rota ağaçları ve önbelleği, hizmet erişim süreleri, işe erişim;
- deniz ızgarası ve feribot güzergâhları, hat planları (güzergâh, süre, araç sayısı), durak ağı;
- saatlik trafik yükü ve araç sayıları, haritadaki araçlar, gece-gündüz ışığı;
- yapı profilleri (elektrik/su/hizmet durumu), şebeke bileşenleri.

Bir birim testi (`tests/save-v3.test.ts`) `transit` ve `traffic` bölümlerinin yalnızca yukarıdaki
alanları taşıdığını denetler.

## Yükleme kuralları

`deserializeGame` bozuk ya da eski bir kayıtla oyunu çökertmez; anlaşılır bir `SaveError` fırlatır
ya da geçersiz parçayı güvenli varsayılanla değiştirir. Hiçbir kayıt sessizce silinmez.

- Boyutu tutmayan dizi, sonlu olmayan yükseklik ya da bilinmeyen bölge → kayıt açılmaz (hata).
- Bilinmeyen `defId`'li, harita dışına taşan, kimliği tekrarlanan ya da başka yapıyla çakışan yapı
  atlanır; yapının altındaki yol, köprü, hat ve boru temizlenir.
- Bilinmeyen yol türü → şehir yolu. Yolu olmayan ya da türü bilinmeyen köprü kaydı silinir.
- Hatlar `readLine` ile tek tek doğrulanır: geçersiz kimlik ya da biçim → hat atlanır; ad, durak
  sayısı, sefer aralığı ve ara noktalar sınırlara çekilir; en çok 40 hat. Yüklemeden sonra
  `sanitize` artık durak olmayan (yıkılmış) yapıları hatlardan çıkarır.
- Ücretler sınırlara çekilir; kalabalık ve son gün kayıtları yalnızca var olan hatlar için okunur.
- Tıkanıklık çarpanlarından 1'den küçük ya da geçersiz olanlar atlanır, en çok 6'ya kırpılır;
  geçmişte 30 günden fazlası varsa en yeni 30 gün kalır.
- Haneler doğrulanır (`unpackHousehold`); var olmayan konuttaki hane kaldırılır, kapasite aşılmışsa
  fazlası taşınır (yükleme sonrası `Simulation.afterLoad`).

## Eski kayıtlar

- **Sürüm 1:** `sim` yoktur → oyun 1 Ocak 2026'da, boş nüfusla, varsayılan vergilerle başlar; hat ve
  boru katmanı boştur; bütün yollar şehir yoludur; köprü ve hat yoktur.
- **Sürüm 2:** `transit` ve `traffic` yoktur → hatsız ve tıkanıklıksız başlar; bütün yollar şehir
  yoludur; köprü yoktur; aylık hesabın ulaşım kalemleri 0'dır. Haneler, işler, vergiler, raporlar
  aynen korunur.
- Eski bir kayıt açılınca oyun bir kez bilgi verir: artık işe, okula ve hizmetlere yol üzerinden
  gidilir; yola bağlı olmayan yapılar "Yol bağlantıları" katmanında görülür. Kayıt, oyuncu
  kaydedince (elle ya da otomatik) sürüm 3 olarak yazılır.

Testler: `tests/save-v2.test.ts` (sürüm 1 → 2) ve `tests/save-v3.test.ts`. Sonuncusu Aşama 2
kodunda üretilmiş gerçek bir sürüm 2 kaydını (`tests/fixtures/save-v2.json`) ve sürüm 1 kaydını
açar; kaydet → yükle → devamın kesintisiz devamla birebir aynı olduğunu (IndexedDB'nin kullandığı
yapısal kopyayla ve "Dosyaya aktar / Dosyadan al" yoluyla), bozuk ulaşım bölümünün ayıklandığını
denetler.

## Biçimi değiştirirken

1. `SAVE_VERSION`'ı bir artır, `serialize.ts` başındaki sürüm listesine bir satır ekle.
2. Yeni alanı isteğe bağlı (`?`) yaz; okurken yoksa güvenli varsayılan kullan, bozuksa ayıkla.
3. Geri hesaplanabilen veriyi kayda koyma (yukarıdaki liste).
4. Bir önceki sürümün gerçek bir kaydını `tests/fixtures/` altına koy (o sürümün kodunda üret) ve
   açıldığını, değerlerin korunduğunu test et; kaydet → yükle → devam testini genişlet.
5. Tipli dizi eklediysen `exportSave`/`importSave` anahtar listelerine ekle.
6. Bu belgeyi ve `ARCHITECTURE.md`'deki kayıt bölümünü güncelle.
