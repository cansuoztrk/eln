# ADA — Oyun sistemleri (Aşama 2: Yaşayan Şehir)

Bu belge şehir simülasyonunun **gerçekte nasıl hesaplandığını** anlatır. Bütün sayılar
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

- Her yetişkin çalışan **aynı adadaki**, çalışır durumdaki (elektriği ve suyu olan) en yakın
  boş işe yerleşir. Yol ağı ya da yolculuk hesabı yoktur: uzaklık yapı merkezleri arasındaki
  düz mesafedir ve yalnızca "hangi iş yeri" seçimini belirler.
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
  ve şebeke bakımı (yol 8, hat 2, boru 3 ₺/kare/ay).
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
- **Kapsam:** hizmet yapısının yarıçapı (kare) içindeki, **aynı adadaki** konutlar hizmete
  erişir. Uzaklık kuş uçuşu ölçülür; **yolculuk süresi değildir.**
- **Etkin kapasite:** hizmet kapasitesi × (0,3 + 0,7 × personel oranı). Yapı çalışmıyorsa
  (elektrik/su yok) kapasite 0'dır.
- **Yük ve erişim:** yarıçaptaki konutların ihtiyacı (ör. ilkokul için ilkokul çağındaki
  çocuklar) toplanır; erişim = kapasite / yük (en çok 1). Kapasitesi aşılan yapının
  kapsamı zayıflar. Erişimi 0,5'e ulaşan nüfus "kapsamda" sayılır.
- **Çevre puanı:** taban 0,35 + atık hizmeti × 0,25 + çevredeki ağaçlar × 0,25 + park × 0,15
  − kirlilik.

## Katalog ve yapı panelleri — `catalog/buildings.ts`, `sim/profile.ts`

- Her yapının simülasyon değerleri (konut ve iş kapasitesi, elektrik/su talebi ve üretimi,
  depo, aylık bakım, vergi türü, hizmet türü/yarıçapı/kapasitesi, çalışma şartları, öncelik,
  gider kalemi, yükseltme etkileri) tek yerden, `buildingProfile(def, seviye)` ile katalogdan
  türetilir. Yeni yapı eklemek için katalogda bir tanım yeterlidir; zorunlu olmayan alanlar
  isteğe bağlıdır. `profileProblems()` tutarsız tanımı (ör. kapasitesiz hizmet) yakalar.
- İnşa menüsü ve yapı paneli **yalnızca simülasyonun kullandığı değerleri** gösterir
  (`ui/format.ts` → `SHOWN_STATS`). Katalogdaki ziyaretçi, öğrenci ve hasta sayılarını henüz
  hiçbir sistem kullanmadığı için gösterilmez; veri Aşama 3'teki yolculuklar için katalogda
  durur. Bir birim testi panelde görünen her değerin profilde karşılığı olduğunu denetler.

## Bilgi katmanları — `overlays.ts`

Normal görünüm dışında altı katman vardır; her biri kare ve yapı renkleri ile **sayılı bir
lejant** üretir (her öğenin simgesi ve metni vardır, renk tek başına anlam taşımaz; sayısı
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

Altı sekme: **Genel, Ekonomi, Enerji, Su, Hizmetler, Nüfus.** Grafikler günlük örneklerden
(son 180 gün) ve ay raporlarından (son 36 ay) çizilir; uydurma ya da doldurma veri yoktur.
Çizgi grafik en az iki günlük veri ister, yoksa bunu söyler. Her grafiğin tablo görünümü
vardır; tek seri lejantsız, çok seri lejantlıdır.

## Kayıt — sürüm 2

- Kayıt biçimi `ada-save` sürüm **2**: dünya (hat ve boru katmanları dahil) + ekonomi +
  şehir simülasyonu (zaman, hız, haneler, sıradaki hane ve taşınma birikimi, rastgele
  üretecin durumu, ay birikimi, ay raporları, günlük örnekler, günlük gelen/giden sayıları,
  vergiler, depolardaki su, son bütçe uyarısının ayı).
- Haneler yer kazanmak için sayı dizisi olarak saklanır; değerler yuvarlanmaz.
- **Sürüm 1 kayıtları açılır:** simülasyon bölümü olmadığı için oyun 01.01.2026'da, boş
  nüfusla ve varsayılan vergilerle başlar; hat ve boru boş gelir. Bozuk alanlar güvenli
  varsayılanlara döner, geçersiz haneler atlanır. Kayıt sessizce silinmez.

## Testler

| Dosya | Denetlediği |
| --- | --- |
| `tests/game.test.ts` | Aşama 1: dünya üretimi, katalog, yerleştirme, yol, arazi, adalar, kayıt biçimi; panelde yalnızca simüle edilen değerler |
| `tests/time.test.ts` | sabit adım, duraklatma, sekme dönüşünde sıçramama, takvim, olay sırası, ay sonu yayını |
| `tests/population.test.ts` | kapasite sınırı, taşınma, yıkımda yer değiştirme, iş, ayrılma, belirlenimcilik, mutluluk (nüfus yokken "—", etkenler, vergi etkisi) |
| `tests/economy.test.ts` | vergi, bakım, ay sonu hesabı ve defter, aynı durumun aynı tutarı vermesi, vergi sınırları, eksi bütçe ve otomatik silmeme, sınırsız bütçe |
| `tests/electricity.test.ts` | bileşenler, öncelikli kesinti, hat bedeli, yapı iletimi |
| `tests/water.test.ts` | pompa-elektrik bağı, santral-arıtma döngüsü, depo |
| `tests/services.test.ts` | yarıçap, ada sınırı, kapasite, personel |
| `tests/overlays.test.ts` | katman renkleri ve lejant sayıları gerçek durumla aynı |
| `tests/save-v2.test.ts` | sürüm 2 kayıt-yükleme eşitliği, sürüm 1 kaydı ve dosyası, bozuk bölüm, daha yeni sürümün reddi |
| `tests/models.test.ts` | her yapının kodla üretilen modeli |
| `tests/turkish.test.ts` | sayılara Türkçe ek (60'a, 75'e, 40'tan …) |
| `tests/perf.test.ts` | isteğe bağlı ölçüm (`npm run bench`); normal koşuda atlanır |
| `e2e/smoke.spec.ts` | Aşama 1 duman testi: yeni oyun, yapı, kayıt, devam |
| `e2e/city.spec.ts` | 15 adımlı yaşayan şehir senaryosu (fareyle kurulum) |
| `e2e/layout.spec.ts` | masaüstü ve telefonda yerleşim |

## Performans

Simülasyon yalnızca oyun saati ilerlerken çalışır; duraklatılmışken ya da sekme gizliyken hiç
çalışmaz. 10 dakikalık sabit adımların çoğu yalnızca saati ilerletir; asıl iş saat başında
(şebekeler, hizmetler, istihdam, mutluluk, göç, gelir-gider birikimi) ve gün başında (örnek,
ay sonu) yapılır. Varsayılan gün uzunluğunda (5 dakika) saat başı 1× hızda ~12,5 saniyede,
3× hızda ~4 saniyede bir gelir.

`npm run bench` ile ölçülen saat başı süresi (Node 22, düz harita, dolu kent; tarayıcıda
benzer, makineye göre değişir):

| Kent | Yapı | Nüfus | Hane | Ortanca | En kötü |
| --- | --- | --- | --- | --- | --- |
| Orta | 191 | ~7.200 | ~3.000 | ~2 ms | ~3 ms |
| Büyük | 755 | ~28.800 | ~12.000 | ~9–11 ms | ~13–16 ms |
| Çok büyük | 1.884 | ~72.000 | ~30.000 | ~25–29 ms | ~30–38 ms |

Mutluluk hesabı hane başına nesne üretmeden, sabit dizilerle yapılır. Bir hızlandırma
sonuçları değiştirmemeli: hanelerin mutluluk ve huzursuzluk değerleri bit düzeyinde aynı
kalmalı. Çok büyük kentte saat başındaki ~30 ms bir karelik takılma demektir; ayrıntı ve
olası iyileştirmeler `TODO.md`'de.
