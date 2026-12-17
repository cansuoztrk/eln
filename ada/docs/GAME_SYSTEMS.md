# ADA — Oyun sistemleri (Aşama 2–4: yaşayan şehir ve ulaşım)

Bu belge şehir simülasyonunun **gerçekte nasıl hesaplandığını** anlatır. Yol ağı, rota bulma,
yolculuklar, trafik, otobüs, feribot ve görsel araçlar ayrı bir belgede:
[`TRANSPORT_SYSTEM.md`](TRANSPORT_SYSTEM.md); tramvay, metro, banliyö, hızlı tren, havalimanı ve uçuşlar:
[`RAIL_AND_AVIATION_SYSTEM.md`](RAIL_AND_AVIATION_SYSTEM.md); kayıt biçimi: [`SAVE_FORMAT.md`](SAVE_FORMAT.md). Bütün sayılar
`src/game/sim/balance.ts` (simülasyon), `src/game/economy/balance.ts` (inşaat bedelleri) ve
`src/game/catalog/buildings.ts` (yapı değerleri) içindedir; buradaki değerler oradan alınmıştır.
Bir sayı değişirse bu belge de güncellenir.

Temel ilke: arayüzde görünen her sayı simülasyonun o anki durumundan ya da kaydedilmiş
geçmişinden gelir. Tahmin olan değerler "tahmin" diye yazılır; uzaklık hiçbir yerde
yolculuk süresi diye sunulmaz.

## Zaman — `TimeSystem`, `calendar.ts`

- Zaman, **1 Ocak 2026 00:00**'dan bu yana geçen oyun dakikası olarak tutulur. Gerçek
  Gregoryen takvim kullanılır (ay uzunlukları, artık yıllar); hesap UTC üzerinden yapılır,
  tarayıcının saat dilimi sonucu değiştirmez.
- **Sabit adım:** simülasyon 10 oyun dakikalık adımlarla ilerler. Gerçek kare süresi bir
  birikime eklenir, birikim bir adım süresini geçtikçe adım işlenir. Böylece 30 FPS'de de
  144 FPS'de de aynı gerçek sürede aynı sayıda adım işlenir.
- **Gün uzunluğu:** 1× hızda bir oyun günü varsayılan olarak **300 gerçek saniye (5 dk)**;
  Ayarlar'dan 1, 2, 5 ya da 10 dakika seçilir. Hızlar: duraklat, 1×, 2×, 3×.
- **Duraklatınca hiçbir şey işlemez:** adım üretilmez, para işlemez, kimse taşınmaz.
- **Sekme arka plandan dönünce sıçrama yok:** bir karenin süresi en fazla 0,1 s sayılır ve
  bir karede en fazla 24 adım işlenir. Sekme gizliyken tarayıcı kareleri durdurduğu için
  zaman da durur; dönünce kaldığı yerden sürer.
- **Olaylar:** her adım sonunda gerekirse sırasıyla `hour` (saat başı), ay değiştiyse
  `monthEnded` → `monthStarted`, sonra `dayChanged`. Ay sonu hesabı, günlük örnek ve arayüz
  yayını (`simUpdated`) `dayChanged`'dan **önce** yapılır; duraklatılmış oyunda bile rapor
  hemen görünür.
- Zaman ve hız kayda yazılır; kayıttan açılan oyun aynı dakikadan sürer. Gün uzunluğu bir
  ayardır (tarayıcıda saklanır), kayda bağlı değildir.

## Nüfus ve haneler — `PopulationSystem`, `CitizenSystem`

- Vatandaşlar **hane** olarak tutulur. Hane türleri: aile (3–5 kişi; iki çalışan yetişkin
  ve çocuklar), genç yetişkin (1–2), öğrenci (1–3), emekli (1–2). Konut tipine göre türlerin
  ağırlıkları değişir (ör. küçük evde aile %62, gökdelende genç yetişkin %50).
- Her hanenin eğitim düzeyi (temel, lise, üniversite), çocukları (ilkokul/lise çağı),
  çalışanları, işleri, mutluluğu ve huzursuzluğu vardır.
- **Nüfus konut kapasitesini asla aşmaz.** Yalnızca elektriği ve suyu olan konuta taşınılır.
- **Taşınma (saatlik):** uygun boş yer × 0,05 × çekicilik kadar birikim oluşur; birikim
  sıradaki hanenin büyüklüğüne ulaşınca hane gelir (saatte en çok 200 hane). Sıradaki hanenin
  konutu ve büyüklüğü önceden seçilir; böylece büyük aileler küçükler kadar gelebilir.
- **Çekicilik (0–1):** mutluluk terimi (30'da 0, 80'de 1; nüfus yokken 0,75), iş terimi
  (boş iş yokken en az 0,35) ve vergi teriminin (en az 0,5) çarpımı.
- **Ayrılma:** mutluluğu 35'in altına inen hanenin huzursuzluğu birikir (mutluluk 0 iken
  saatte 0,04); 1'e ulaşınca hane şehirden ayrılır. Mutluluk eşiğin üstündeyken huzursuzluk
  saatte 0,02 azalır. Elektriği ya da suyu kesilen konutta mutluluk 30'u geçemediği için
  sakinler zamanla ayrılır. Konut yıkılınca ya da kapasitesi azalınca sakinler adadaki boş
  konuta taşınır, yer yoksa ayrılır. Ayrılma nedeni (mutsuzluk, yıkım, kapasite) olayla
  bildirilir.
- Bütün rastgelelik kentin **kayıtlı üretecinden** gelir (mulberry32): kayıttan devam eden
  oyun, hiç kaydedilmemiş oyunla birebir aynı ilerler.

## İstihdam — `EmploymentSystem`

- Her yetişkin çalışan, çalışır durumdaki (elektriği ve suyu olan) iş yerleri içinde
  **yolculuk süresi en kısa** boş işe yerleşir: yol ağında otomobil süresi (dünün
  tıkanıklığıyla) ya da otobüs/feribot hattıyla kapıdan kapıya süre, hangisi kısaysa; en çok
  60 dakika. Kuş uçuşu mesafe kullanılmaz.
- **Işınlanma yok:** yolu olmayan evden kimse işe gidemez; yol ya da hatla hiçbir çalışan iş
  yerine ulaşamayan çalışan işsiz kalır ve "işe ulaşamayan" diye ayrıca sayılır (şehir
  panelinde ayrı satır; yeni taşınan hanenin çalışanları geldikleri saatte sayıma katılır). Yol
  adalar arasında ancak köprüyle, feribot hattı her zaman bağlantı kurar.
- Yol ya da hat değişip işine bağlantı tamamen koparsa çalışan işini bırakır; yalnızca yolculuk
  uzadıysa işini korur. Eşleştirme yalnızca bir şey değişince (boş iş, yol, hat, tıkanıklık
  çarpanları, taşınma) yeniden yapılır.
- Çalışmayan iş yeri personelini korur ama yeni kimseyi işe almaz.
- İşgücü, çalışan ve iş sayıları şehir panelinde ve istatistiklerde gerçek değerleriyle
  görünür; personel oranı hizmet yapılarının kapasitesini etkiler.

## Mutluluk — `HappinessSystem`

- Hane mutluluğu = geçerli **11 etkenin** ağırlıklı ortalaması (0–100):
  konut (1,0), iş (1,4), elektrik (1,6), su (1,6), sağlık (1,1), eğitim (0,9), güvenlik (1,0),
  çevre (0,8), sosyal (0,7), ekonomi (0,8), vergi (0,9). Haneye uygulanmayan etken (ör. çocuğu
  olmayan hanede eğitim) hesaba katılmaz.
- **Temel ihtiyaç:** elektriği ya da suyu olmayan konutta mutluluk 30'u geçemez.
- **Yavaş değişim:** hane mutluluğu her saat hedefe %10 yaklaşır; ani sıçrama olmaz.
- **Kent mutluluğu** hanelerin kişi sayısıyla ağırlıklı ortalamasıdır. **Nüfus 0 iken
  mutluluk gösterilmez ("—")**; asla 100 diye yazılmaz.
- Şehir panelindeki "Etkenler" listesi her etkenin kent ortalamasını ve düşükse ne
  yapılabileceğini söyler.

## Ekonomi — `EconomySystem`

- **Gelir:** konut vergisi (hanelerin ücret ve emekli gelirleri × konut vergisi; varsayılan
  %10) ve ticari vergi (iş yerlerinin cirosu × ticari vergi; varsayılan %12). Vergiler %0–25
  arasında, %1 adımla ayarlanır. Ücretler eğitime göre ayda 800 / 1.100 / 1.600 ₺ (iş türüne
  göre bir çarpanla); emekli geliri 650 ₺. Ciro = çalışan × iş başına ciro (ticaret 600,
  ofis 700 ₺). Dükkânlarda bu, adanın alışveriş talebiyle (kişi başı aylık 420 ₺ harcama /
  dükkânların satış kapasitesi, en çok 1) çarpılır: müşteri yoksa ciro da yoktur.
- **Gider:** yapı bakımı (katalogdaki aylık bakım, seviyeye göre), elektrik ve su üretim
  gideri (üretilen miktar × yapının birim üretim gideri), kamu hizmeti işletme gideri,
  şebeke bakımı (hat 2, boru 3 ₺/kare/ay) ve Aşama 3'ün ulaşım kalemleri: yol bakımı yol
  türüne göre (5–36 ₺/kare/ay), köprü bakımı köprü türüne göre (30–70 ₺/kare/ay), otobüs
  durağı ve feribot terminali bakımı, otobüs ve feribot işletme gideri (liman ticari bir iş yeri
  olarak yapı bakımına yazılır). Aşama 4'ün kalemleri türe göre ayrıdır: tramvay, metro,
  banliyö ve hızlı tren işletmesi (araç başına günlük gider) ve çekiş elektriği (araç-km
  başına), uçuş işletmesi (uçak başına günlük gider ve uçuş başına km gideri), ray ailesine göre
  altyapı bakımı (tramvay, metro, demiryolu, havalimanı: o ailenin ray kareleri ve yapıları).
- **Toplu taşıma geliri:** her gün sonunda hatların o günkü yolcularından bilet geliri (her
  binişte) ve araç × günlük gider hesaplanır, ay boyunca birikir; havalimanları geçen yolcu
  başına yolcu geliri getirir (ayrıntı `TRANSPORT_SYSTEM.md`, `RAIL_AND_AVIATION_SYSTEM.md`).
- **Birikim:** gelir ve giderler her saat o anki oranlarla birikir; ay uzunluğu gerçek
  takvimden gelir.
- **Ay sonu:** birikimler kalem kalem kasaya işlenir (tam liraya yuvarlanır; sıfır kalem
  yazılmaz), bir **ay raporu** kesilir (son 36 ay saklanır) ve ekonomi panelinde "Geçen ay"
  olarak görünür.
- **Tahmin:** ekonomi paneli ayın şimdiye kadarki birikimini ve ay sonu tahminini (kalan
  saatler × şu anki oranlar) ayrı gösterir.
- **Düşük bütçe uyarısı:** para negatifse ya da iki aylık gideri karşılamıyorsa ayda en
  fazla bir kez uyarı çıkar. **Oyun hiçbir yapıyı kendiliğinden silmez ya da kapatmaz.**
- Sınırsız bütçe modunda (Yaratıcı) para azalmaz ve uyarı çıkmaz; hesap yine gösterilir.

## Elektrik — `ElectricitySystem`, `NetworkSystem`, `networks.ts`

- Üreticiler: elektrik santrali (60.000 kW, su ister), güneş (8.000 kW), rüzgâr türbini
  (2.500 kW). Tüketim katalogdaki negatif `power` değeridir (ör. küçük ev 5 kW).
- **İletkenler:** hat kareleri dört komşusuyla bağlanır (çapraz bağlanmaz); hattın değdiği
  yapı şebekeye bağlanır; **bitişik iki yapı şebekeyi birbirine taşır.** Bağlı bileşenler
  yalnızca hat, boru ya da yapı değişince yeniden hesaplanır.
- **Öncelikli kesinti:** bir bileşenin üretimi talebi karşılamazsa sırayla kesilir:
  6 ulaşım ve eğlence → 5 ticaret → 4 konut → 3 kamu ve eğitim → 2 acil hizmetler →
  1 altyapı tesisleri. Aynı sınıfta en son kurulan yapı önce kesilir.
- Hat şebeke aracıyla (N) sürüklenerek döşenir; kare bedeli inşaat bedellerindedir,
  kaldırınca yarısı iade edilir. Hat suya döşenemez; üzerine yapı kurulursa yapı hattı
  içine alır, bağlantı sürer. Direkler ve teller kodla, araziyi izleyerek çizilir.

## Su — `WaterSystem`

- Üreticiler: su pompası (1.200 m³/gün, 45 kW elektrik ister) ve arıtma tesisi
  (6.000 m³/gün, 180 kW ister). Su deposu (500 m³, 5 kW) üretim fazlasını saklar, üretim
  yetmeyince şebekeyi besler; saatte en fazla kapasitesinin dörtte biri kadar dolar ya da
  boşalır.
- Borular elektrik hattıyla aynı kurallarla bağlanır; yer altındadır, yalnızca su
  katmanında ve şebeke aracında görünür.
- Elektrik ile su yalnızca elektrikle çalışan tesisler üzerinden birbirine bağlıdır: pompa
  elektriksiz kalırsa durur ve suyu kesilen yapılar etkilenir. Santral de su ister; ikisi
  birbirini besliyorsa bağ kopunca ikisi birlikte durur.

## Hizmetler — `ServiceCoverageSystem`

- Hizmet türleri: sağlık, ilkokul, lise, üniversite, güvenlik (polis), itfaiye, sosyal ve
  kültür, atık toplama (katalogdaki `serviceType`). Her hizmetin yükü kendi kitlesinden
  gelir: sağlık bütün sakinler, ilkokul ilkokul çağındaki çocuklar, lise lise çağındaki
  gençler, üniversite öğrenciler.
- **Kapsam (Aşama 3):** hizmet yapısı **yol üzerinden** ulaştığı konutlara hizmet verir.
  Katalogdaki yarıçap bir süre sınırına çevrilir: yarıçap × 100 m × 1,3 ÷ 500 m/dk (18 karelik
  hastane ≈ 4,7 dk); süre serbest akıştaki otomobil süresidir. Sınırın %60'ına kadar erişim
  ağırlığı tamdır, sınırda yarıya iner. Köprü yolun parçasıdır; feribot hizmete sayılmaz. Yolu
  olmayan hizmet yapısı ya da konut hizmet alamaz.
- **Etkin kapasite:** hizmet kapasitesi × (0,3 + 0,7 × personel oranı). Yapı çalışmıyorsa
  (elektrik/su yok) kapasite 0'dır.
- **Yük ve erişim (iki adımlı yüzen alan):** her hizmet yapısı için oran = etkin kapasite ÷
  ulaştığı ihtiyaç sahibi nüfus (konut başına erişim ağırlığıyla; ör. ilkokul için ilkokul
  çağındaki çocuklar). Her konutun erişimi = kendisine ulaşan yapıların oran × ağırlık toplamı
  (en çok 1). Kapasitesi aşılan yapının kapsamı zayıflar. Erişimi 0,5'e ulaşan nüfus
  "kapsamda" sayılır. Kimin kime ulaştığı yalnızca yol, köprü ya da yapı değişince yeniden
  hesaplanır.
- **Çevre puanı:** taban 0,35 + atık hizmeti × 0,25 + çevredeki ağaçlar × 0,25 + park × 0,15
  − kirlilik.

## Katalog ve yapı panelleri — `catalog/buildings.ts`, `sim/profile.ts`

- Her yapının simülasyon değerleri (konut ve iş kapasitesi, elektrik/su talebi ve üretimi,
  depo, aylık bakım, vergi türü, hizmet türü/yarıçapı/kapasitesi, çalışma şartları, öncelik,
  gider kalemi, yükseltme etkileri) tek yerden, `buildingProfile(def, seviye)` ile katalogdan
  türetilir. Yeni yapı eklemek için katalogda bir tanım yeterlidir; zorunlu olmayan alanlar
  isteğe bağlıdır. `profileProblems()` tutarsız tanımı (ör. kapasitesiz hizmet) yakalar.
- İnşa menüsü ve yapı paneli **yalnızca simülasyonun kullandığı değerleri** gösterir
  (`ui/format.ts` → `SHOWN_STATS`). Ziyaretçi, öğrenci ve hasta sayıları Aşama 3'ten beri
  yolculuk talebinde kullanılır (alışveriş, eğlence ve turist çekimi; okul ve hastane
  kapasitesi) ve yalnızca kullanıldıkları yapılarda gösterilir. Bir birim testi panelde görünen
  her değerin profilde karşılığı olduğunu denetler.

## Bilgi katmanları — `overlays.ts`

Normal görünüm dışında yirmi bir katman vardır: aşağıdaki altı şehir katmanı, beş yol katmanı
(yol ağı, yol bağlantıları, trafik yoğunluğu, yol erişilebilirliği, hizmet erişim süreleri; ayrıntı
`TRANSPORT_SYSTEM.md`) ve on toplu taşıma katmanı (otobüs ve feribot hatları; Aşama 4'te tramvay,
metro, banliyö ve hızlı tren ağları, yer altı görünümü, havalimanı ve uçuş rotaları, yolcu yoğunluğu,
aktarma merkezleri; ayrıntı `RAIL_AND_AVIATION_SYSTEM.md`). Her biri kare ve yapı renkleri ile
**sayılı bir lejant** üretir (her öğenin simgesi ve metni vardır, renk tek başına anlam taşımaz; sayısı
sıfır olan durum lejantta gösterilmez):

| Katman | Gösterdiği |
| --- | --- |
| Elektrik | çalışan/duran santraller; elektriği olan, kesintideki ve bağsız yapılar; santrale bağlı ve ulaşmayan hat kareleri |
| Su | çalışan/duran tesisler, depolar; suyu olan, yetmeyen ve bağsız yapılar; tesise bağlı ve ulaşmayan borular |
| Hizmet kapsamı | seçilen hizmetin alanı (zemin), hizmet yapıları ve konutların erişim düzeyi |
| Nüfus yoğunluğu | kare başına kişi (konutun kapladığı alana bölünür) ve çevre ortalaması |
| Konut doluluğu | dolu, doluyor, az dolu, boş ve kullanılamayan konutlar |
| Mutluluk | hane ortalaması (75+, 55–74, 35–54, 35'in altı) ve boş konutlar |

## Şehir istatistikleri — `ui/hud/StatsDialog.tsx`

Yedi sekme: **Genel, Ekonomi, Enerji, Su, Hizmetler, Nüfus, Ulaşım.** Ulaşım sekmesinin alt
bölümleri: Genel bakış, Tramvay, Metro, Banliyö, Hızlı tren, Hava ulaşımı, Aktarma merkezleri,
Toplam yolculuk. Grafikler günlük örneklerden
(son 180 gün) ve ay raporlarından (son 36 ay) çizilir; uydurma ya da doldurma veri yoktur.
Çizgi grafik en az iki günlük veri ister, yoksa bunu söyler. Her grafiğin tablo görünümü
vardır; tek seri lejantsız, çok seri lejantlıdır.

## Kayıt — sürüm 4

- Kayıt biçimi `ada-save` sürüm **4**: dünya (yol türleri, köprüler, hat ve boru katmanları;
  Aşama 4'te ray, ray bağlantıları, ray köprüleri ve metro tünelleri dahil) + ekonomi + şehir
  simülasyonu (zaman, hız, haneler, sıradaki hane ve taşınma birikimi, rastgele üretecin durumu,
  ay birikimi, ay raporları, günlük örnekler, günlük gelen/giden sayıları, vergiler, depolardaki
  su, son bütçe uyarısının ayı) + ulaşım (bütün türlerin hatları: araç sayısı, sefer saatleri,
  gece seferi, uçak türü ve varış; bilet ücretleri, kalabalık cezaları, hatların son günü,
  istasyon kalabalığı, tıkanıklık çarpanları, 30 günlük trafik geçmişi) + bugünkü uçuşlar.
- Haneler yer kazanmak için sayı dizisi olarak saklanır; değerler yuvarlanmaz. Yeniden
  hesaplanabilen veri (yol ve ray grafiği, rotalar, hat çözümleri, trafik ataması, görsel
  trenler ve uçaklar) kayda girmez.
- **Sürüm 1, 2 ve 3 kayıtları açılır:** eksik bölümler güvenli varsayılanla başlar (sürüm 1'de
  simülasyon 01.01.2026'dan, sürüm 1–2'de bütün yollar şehir yolu, köprü ve hat yok, sürüm 1–3'te
  ray, raylı hat ve uçuş yok). Bozuk alanlar ayıklanır, kayıt sessizce silinmez. Alan alan
  ayrıntı: [`SAVE_FORMAT.md`](SAVE_FORMAT.md).

## Testler

| Dosya | Denetlediği |
| --- | --- |
| `tests/game.test.ts` | Aşama 1: dünya üretimi, katalog, yerleştirme, yol, arazi, adalar, kayıt biçimi; panelde yalnızca simüle edilen değerler |
| `tests/time.test.ts` | sabit adım, duraklatma, sekme dönüşünde sıçramama, takvim, olay sırası, ay sonu yayını |
| `tests/population.test.ts` | kapasite sınırı, taşınma, yıkımda yer değiştirme, iş (yol bağlantılı), ayrılma, belirlenimcilik, mutluluk (nüfus yokken "—", etkenler, vergi etkisi) |
| `tests/economy.test.ts` | vergi, bakım, ay sonu hesabı ve defter, aynı durumun aynı tutarı vermesi, vergi sınırları, eksi bütçe ve otomatik silmeme, sınırsız bütçe |
| `tests/electricity.test.ts` | bileşenler, öncelikli kesinti, hat bedeli, yapı iletimi |
| `tests/water.test.ts` | pompa-elektrik bağı, santral-arıtma döngüsü, depo |
| `tests/services.test.ts` | yol üzerinden süre sınırı ve süreyle azalan erişim, yolsuz konut, köprü, kapasite, personel, çevre puanı (feribotun hizmete sayılmaması `ferry.test.ts`'te) |
| `tests/overlays.test.ts` | katman renkleri ve lejant sayıları gerçek durumla aynı |
| `tests/save-v2.test.ts` | sürüm 2 kayıt-yükleme eşitliği, sürüm 1 kaydı ve dosyası, bozuk bölüm, daha yeni sürümün reddi |
| `tests/save-v3.test.ts` | sürüm 3 kayıt-yükleme-devam eşitliği (veritabanı ve dosya), gerçek sürüm 2 ve sürüm 1 kayıtları, bozuk ulaşım bölümü |
| `tests/save-v4.test.ts`, `save-phase4.test.ts` | sürüm 4 kayıt-yükleme-devam eşitliği (bütün raylı türler ve uçuşlarla, ay sonunu geçerek), bozuk ve rastgele bozulmuş alanlar, gerçek Aşama 3 kaydı (`fixtures/save-v3.json`) |
| `tests/rail.test.ts`, `trains.test.ts`, `line-schedule.test.ts`, `line-editor.test.ts`, `multimodal.test.ts`, `air.test.ts`, `air-lines.test.ts`, `air-ui.test.ts`, `air-fleet.test.ts`, `transit-stats.test.ts`, `network-layers.test.ts`, `transport-economy.test.ts` | Aşama 4: ray çizimi ve raylı hatlar, görsel trenler, sefer saatleri ve gece seferi, hat düzenleyicisi, çok türlü yolculuk ve tercih profilleri, havalimanı ve uçuşlar, görsel uçaklar, tür istatistikleri, ağ katmanları, tür kalemleri (ayrıntı `RAIL_AND_AVIATION_SYSTEM.md`) |
| `tests/determinism.test.ts`, `sort.test.ts` | aynı tohumla nüfus, bütçe, eşleşmeler, trafik, hat yükleri ve kayıt verisinin kayıtlı izle bit düzeyinde aynı çıkması (hızlandırmalar sonucu değiştirmez); süre ve kimliğe göre sıralama |
| `tests/transport-graph.test.ts`, `commute.test.ts`, `traffic.test.ts`, `transit.test.ts`, `ferry.test.ts`, `transport-layers.test.ts`, `vehicles.test.ts` | ulaşım: yol grafiği ve rotalar, işe gidiş, trafik, otobüs, feribot, ulaşım katmanları, görsel araçlar (ayrıntı `TRANSPORT_SYSTEM.md`) |
| `tests/models.test.ts` | her yapının kodla üretilen modeli |
| `tests/turkish.test.ts` | sayılara Türkçe ek (60'a, 75'e, 40'tan …) |
| `tests/release.test.ts` | ana menüdeki ve yardımdaki sürüm `package.json` ile aynı; 0.N sürümü N. aşama |
| `tests/perf.test.ts` | isteğe bağlı ölçüm (`npm run bench`); normal koşuda atlanır |
| `e2e/smoke.spec.ts` | Aşama 1 duman testi: yeni oyun, yapı, kayıt, devam |
| `e2e/city.spec.ts` | 15 adımlı yaşayan şehir senaryosu (fareyle kurulum; yolsuz evden işe gidilemediği, yol çekilince işe girildiği) |
| `e2e/layout.spec.ts` | masaüstü (1440×900), telefon (390×844) ve küçük telefonda (360×740) yerleşim: üst çubuk, paneller (Ulaşım dahil), 21 katmanın lejantı, 7 istatistik sekmesi ve ulaşım alt bölümleri, ayrıntı paneli; her düğmenin dokunulabilir olması |
| `e2e/transport.spec.ts` | 19 adımlı ulaşım senaryosu: masaüstünde fareyle, telefonda dokunmayla |
| `e2e/rail.spec.ts` | 29 adımlı raylı sistem ve havacılık senaryosu: masaüstünde fareyle, telefonda dokunmayla |
| `e2e/line-editor.spec.ts` | Hat düzenleyicisi: renk, sürükleyerek ve oklarla sıralama, yön, başa ekleme, düzenleme, kayıt; masaüstünde fareyle, telefonda dokunmayla |

## Performans

Simülasyon yalnızca oyun saati ilerlerken çalışır; duraklatılmışken ya da sekme gizliyken hiç
çalışmaz. 10 dakikalık sabit adımların çoğu yalnızca saati ilerletir; asıl iş saat başında
(şebekeler, hizmetler, istihdam, mutluluk, göç, gelir-gider birikimi, saatin trafik yükü) ve gün
başında (günün yolcu talebi, ulaşım biçimi seçimi ve trafik ataması, tıkanıklık çarpanları, bütün
hat türlerinin ve uçuşların geliri ve gideri, istasyon kayıtları, örnek, ay sonu) yapılır.
Varsayılan gün uzunluğunda (5 dakika) saat başı 1× hızda ~12,5 saniyede, 3× hızda ~4 saniyede bir;
gün sonu 1× hızda 5 dakikada, 3× hızda ~100 saniyede bir gelir.

`npm run bench` iki öbek ölçer. İlki düz haritaya yol ızgaralı bir kent kurar (yapıların ön cephesi
yola bakar; elektrik, su ve temel hizmetler yeter). İkincisi (Aşama 4) aynı kentlere
`tests/cities.ts` → `addTransit` ile raylı ve hava ulaşımı ekler: yol satırlarının bir kısmında
tramvay (ray yolla paylaşılır), bir kısmının altında metro tüneli ve istasyonları, güneyde banliyö
ve hızlı tren koridoru, en güneyde 2.800 m pistli bir havalimanı ve harita dışındaki şehirlere uçuş
hatları; otobüs hatları kalır, her raylı hat önizlemenin istediği araç sayısıyla kurulur. Her kent
dolana kadar 20 gün ilerletilir, sonra 48 saatlik adım ölçülür. Gün sonunu içeren iki adım ayrıca
yazılır; "olağan saat" onların dışındaki 46 saattir. Süreler makineye göre değişir; aynı makinede
koşudan koşuya ±%30 oynar.

**Aşama 4 sonu** (Node 22, 2026-12-17):

| Kent | Yapı | Nüfus | Günlük yolculuk | Olağan saat ortanca | Olağan saat en kötü | Gün sonu adımı |
| --- | --- | --- | --- | --- | --- | --- |
| Orta, yol | 191 | 7.196 | 8.565 | 1,83 ms | 9,72 ms | 9,5 / 10,1 ms |
| Orta, raylı ve hava | 259 | 7.200 | 10.467 | 1,51 ms | 2,77 ms | 9,7 / 8,6 ms |
| Büyük, yol | 755 | 28.796 | 33.869 | 10,85 ms | 45,48 ms | 27,3 / 23,5 ms |
| Büyük, raylı ve hava | 881 | 28.800 | 38.846 | 8,91 ms | 11,17 ms | 47,0 / 48,1 ms |
| Çok büyük, yol | 1.884 | 72.000 | 84.384 | 22,48 ms | 30,37 ms | 67,7 / 72,9 ms |
| Çok büyük, raylı ve hava | 2.069 | 72.000 | 91.590 | 21,30 ms | 30,38 ms | 116,2 / 147,3 ms |

Raylı ve hava kentlerinde dün taşınan yolcu (aynı koşu): orta kentte tramvay 222, metro 127, otobüs
109, banliyö 3, hızlı tren 0, uçuş 92; çok büyük kentte tramvay 640, metro 406, otobüs 44, banliyö 2,
hızlı tren 0, uçuş 791. Banliyö ve hızlı tren bu kentlerde çok az yolcu taşır (ikisi de kentin güney
kenarındaki koridorda; nedeninin ayrıntılı incelenmesi `TODO.md`'de açık); iki türün gerçekten yolcu
taşıdığı birim testlerinde ve uçtan uca senaryoda denetlenir. Ulaşım katmanlarının üretimi (yedi koşunun
ortancası) orta kentte katman başına 0,14–0,72 ms, çok büyük kentte en çok 6,33 ms (metro ağı).

**Gün sonu nereye gidiyor** (çok büyük raylı ve hava kenti, gün başına): gün sonu trafik hesabı
105,7 ms — içinde yolcu talebi ~59,1 ms, ulaşım biçimi seçimi ve yol ataması ~44,4 ms, hat yükleri
~2,0 ms —, tıkanıklık çarpanları ve geçmiş 3,6 ms, istatistik geçmişi ve özet 2,1 ms, hat ve sefer
hesabı 0,58 ms; geri kalanı o saatin olağan işidir.

**Aşama 4'te hızlandırma.** Gün sonunda hat ve istasyon kalabalığı değişince hat çözümleri ve
durakların yürüme alanları korunur, yalnızca durak ağı ve konutların erişim listeleri yeniden kurulur
(`invalidateCosts`); tıkanıklık değişince yalnızca otomobil süresine bağlı otobüs hatları yeniden
çözülür (`invalidateRouting`); yürüme alanları dünya değişene kadar saklanır; erişim listeleri sıkı
tablolarda, tipli birleştirme sıralamasıyla kurulur (`src/game/core/sort.ts`). Çok büyük raylı ve hava kentinde gün sonu 188,8 / 200,9 ms'den
132,5 / 134,9 ms'ye, en kötü olağan saat 70,9 ms'den 53,7 ms'ye indi. Sonuç bit düzeyinde aynıdır:
`tests/determinism.test.ts` raylı ve hava ulaşımlı kentin izini hızlandırmadan önceki kodla kaydetti.

**Web Worker kararı:** simülasyon ana iş parçacığında kaldı. Ölçülen en uzun adım (çok büyük raylı ve
hava kentinde gün sonu, koşudan koşuya ~115–150 ms) 3× hızda ~100 saniyede bir gelir; olağan saat çok
büyük kentte bile ~20–23 ms'dir. Bir işçiye taşımak durumu her adımda kopyalamayı ya da paylaşmayı gerektirir; bugünkü
süreler bu karmaşıklığı haklı çıkarmıyor. Kayıt biçimi düz veri olduğundan ileride taşınabilir
(`TODO.md`).

Mutluluk hesabı hane başına nesne üretmeden, sabit dizilerle yapılır. Bir hızlandırma
sonuçları değiştirmemeli: hanelerin mutluluk ve huzursuzluk değerleri, trafik hacimleri, hat
yükleri ve çarpanlar bit düzeyinde aynı kalmalı. Olası iyileştirmeler `TODO.md`'de.

### Aşama 3 ölçümü (2026-12-03)

Yalnızca yol ızgaralı kent, aynı makinede art arda iki koşu:

| Kent | Yapı | Nüfus | Günlük yolculuk | Olağan saat ortanca | Olağan saat en kötü | Gün sonu adımı |
| --- | --- | --- | --- | --- | --- | --- |
| Orta | 191 | 7.196 | 8.565 | 1,6–1,8 ms | 3,8–4,7 ms | 3,5–6,1 ms |
| Büyük | 755 | 28.796 | 33.869 | 7,5–8,3 ms | 19,7–28,7 ms | 17,7–28,4 ms |
| Çok büyük | 1.884 | 72.000 | 84.384 | 23,3–29,0 ms | 34,2–43,0 ms | 64,9–83,6 ms |

**Aşama 2 ile karşılaştırma.** Aynı yol ızgaralı kent Aşama 2 kodunda (sürüm 0.2.0) aynı oturumda
iki kez ölçüldü: 72.000 kişide saat başı ortanca 28,0–29,8 ms, en kötü 42,0–46,3 ms; gün sonunu
içeren saat 25–32 ms (Aşama 3'ün başında alınan referans: ortanca 26,1 ms, en kötü 41,7 ms).
Olağan saat Aşama 2 düzeyinde kaldı (fark ölçüm gürültüsü içinde). Yeni maliyet günde bir kez
gelen gün sonu adımıydı: çok büyük kentte Aşama 2'ye göre ~40–55 ms fazla.

**Nereye gidiyordu** (72.000 kişi, 48 saat, sistem çağrıları sarılarak ölçüldü; toplam ~1,33 sn):
mutluluk %34, gelir-gider oranları (`EconomySystem.accrue`) %24, hizmet kapsamı (yol süresiyle) %18,
gün sonu trafik ataması (`TrafficSystem.endOfDay`, çağrı başına 41–80 ms) %9, şebeke çözümü %6,
özet yayını %6; saatlik trafik, istihdam ve göç her biri %1'in altında.
