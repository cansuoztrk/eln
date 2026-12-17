# ADA — Açık işler

Aşama 4 sonunda bilinen eksikler, sınırlamalar ve iyileştirme fikirleri. Burada yazanlar
oyunda **yoktur**; arayüz de varmış gibi göstermez. Tamamlanan iş buradan silinip
[`CHANGELOG.md`](CHANGELOG.md)'ye yazılır.

## Performans

- **Saat başı adım çok büyük kentte uzun.** `npm run bench` (2026-12-17): ~72.000 kişide olağan
  saat ortanca ~21–22 ms, en kötü ~30 ms (~28.800 kişide ortanca ~9–11 ms, en kötü ~11–45 ms).
  Varsayılan gün uzunluğunda (300 sn) 3× hızda saat başı ~4 saniyede bir gelir; çok büyük kentte bu,
  birkaç saniyede bir bir karelik takılma demektir. Dağılım (72.000 kişilik raylı ve hava kenti,
  saat başına): mutluluk ~7,5 ms, gelir-gider oranları (`EconomySystem.accrue` → `rates`, her saat
  bütün haneler ve yapılar) ~5,4 ms, hizmet kapsamı ~4,8 ms, şebeke çözümü ~1,7 ms, özet yayını
  ~1,3 ms.
- **Gün sonu adımı:** ~72.000 kişide yol kentinde ~68–73 ms, raylı ve hava kentinde ~116–147 ms
  (yolcu talebi ~59 ms, ulaşım biçimi seçimi ve yol ataması ~44 ms; hat ve uçuş hesabı ~0,6 ms);
  3× hızda ~100 saniyede bir.
- Olası adımlar (sonuç değişmemeli: haneler, trafik hacimleri ve çarpanlar eski kodla bire bir
  aynı çıkmalı; bunu bir test denetlemeli):
  - `rates()` sonucunu haneler, yapılar ya da vergiler değişmedikçe önbellekte tutmak;
  - hizmet kapsamını yalnızca yapı, hane, yol ya da şebeke durumu değişince yeniden hesaplamak;
  - hane işini saat başına toplamak yerine 10 dakikalık adımlara dilimlemek;
  - gün sonu atamasını günün son saatlerine yaymak (yolcu talebi ve biçim seçimi gün sonunun
    ~%80'i);
  - simülasyonu bir Web Worker'a taşımak (kayıt biçimi zaten düz veri). Bugünkü ölçümler bunu
    gerektirmiyor (`GAME_SYSTEMS.md` → Performans).
- İlk yüklemede indirilen JavaScript 1.586 kB (gzip 471 kB; Aşama 3'te tek paket 1.366 kB / 398 kB):
  oyun kodu 571 kB, three.js 555 kB, React 219 kB ve ortak bir parça 240 kB. İstatistik, yardım ve
  menü pencereleri ayrı parçalardır (toplam 73 kB, açılınca yüklenir); dünya üretimi işçisi 258 kB.
  Parçalar Vite'ın 1.200 kB uyarı sınırının altında. Raylı ve hava araçları, modelleri ve panelleri
  ilk yüklemede gelir; kullanılınca yüklenecek parçalara bölünebilir.

## Ulaşım

Sıralı plan [`ROADMAP.md`](ROADMAP.md)'de (Aşama 4–6); nereden başlanacağı
[`TRANSPORT_SYSTEM.md`](TRANSPORT_SYSTEM.md#yeni-bir-ulaşım-türü-eklemek)'de.

- Liman iş yeri olarak çalışır; yük taşımaz. `MODES`'ta deniz otobüsü tanımlıdır ama kapalıdır
  (`available: false`); diğer bütün türler açıktır.
- Trafik saatlik ortalama akımdır; araç araç kuyruk, şerit değiştirme, otopark kapasitesi ve
  tek yönlü yol yok. Kavşak gecikmesi kol sayısına ve yol türüne bağlı sabit bir süredir
  (trafik ışığı yok).
- Otoyolun giriş vermemesi dışında bağlantı rampası ya da katlı kavşak kuralı yok.
- Taksi yalnızca ulaşım biçimi seçiminde ve görsel araç olarak var; taksi filosu ve durağı yok.
- Ticari ve yük aracı yolculukları trafikte sayılır; yük ekonomisi (tedarik, depo, liman
  kargosu) yok.
- Bilet ücreti tür başınadır ve her binişte alınır (aktarmalı yolculuk iki bilet öder); hat başına
  ücret, aktarma indirimi ya da abonman yok.
- Hat düzenleyicisinde sürükleme listeyi kendiliğinden kaydırmaz: durak listesi panelde kaydığında
  (çok duraklı hat) görünmeyen bir sıraya sürüklemek için oklar kullanılır. Sürüklerken satırlar
  yerinde kalır, bırakılacak yer bir çizgiyle gösterilir. Uçuş hattında yön çevirme yoktur (ana üs
  ile varışın rolleri ayrı: uçaklar ana üste park eder); hattın iki ucu listeden çıkarılıp yeniden
  seçilir.
- Aktarmalı yolculukta ikinci hattın o saatte seferi yoksa yolcu birinci hatta taşınmış, ikinci
  hatta karşılanmamış sayılır; güzergâh o saate göre yeniden seçilmez.
- Sinyalizasyon yok: her raylı hat yalnızca kendi tek hatlı kesimlerine göre en kısa sefer aralığı
  alır; aynı rayı kullanan farklı hatların trenleri birbirini beklemez (`ROADMAP.md` → Aşama 5).
- Ray deposu ve uçak park yeri hatlar arasında bir havuzdur: yeni hatta araç ya da uçak alırken
  yalnızca boştaki yer kullanılır; yer azalırsa (depo ya da park yeri yıkılınca) kimliği büyük hat
  önce yer kaybeder ve çalışan aracı azalır.
- Havacılık: pist her havalimanında tek yönde kullanılır (rüzgâr yok); hava sahası ve yaklaşma
  sırası yok, yalnızca pist kuyruğu; harita dışındaki varışın pisti sınırsız sayılır; uçuş rotaları
  katmanı rotayı düz çizgi olarak (iki havalimanı arası ya da varışın yönünde harita kenarına)
  çizer.
- Uçuş yolcusunun kara yolculuğu yalnızca kalkış tarafında hesaplanır: evden, otelden ya da iş yerinden
  havalimanına gidiş-dönüş otomobil, taksi ya da toplu taşıma seçiminden geçer. Varış havalimanından son
  varış noktasına ayrı bir yolculuk (ör. uçak → tren → varış bölgesi) kurulmaz; haritadaki varış
  havalimanının çevresindeki nüfus yalnızca talebin ağırlığıdır.
- Pist genişliği ayrı bir değer değildir (her pist bir kare genişliğinde); uçak türünü pistin uzunluğu
  sınırlar.
- Ulaşım yapılarında (duraklar, istasyonlar, depolar, terminal, kule) yükseltme seçeneği tanımlı değildir;
  durağı istasyona büyütmek yıkıp yeniden kurmakla olur.
- Ölçüm kentlerinde (`tests/cities.ts`) banliyö ve hızlı tren günde 0–3 yolcu taşır; ikisi de
  kentin güney kenarındaki koridordadır. Nedeni (yürüme alanı, aktarma, bilet ya da biçim seçimi
  dengesi) ayrıntılı incelenmedi; e2e kasabasında ve birim testlerinde iki tür de yolcu taşır.
- Feribot hizmet erişimine (acil hizmetler dahil) bilerek sayılmaz; hastane gibi hizmetler
  adalar arasına yalnızca köprüyle ulaşır.
- Ulaşım biçimi seçimi ve talep sabitleri (`MODE_CHOICE`, `TRIPS`, `src/game/sim/balance.ts`)
  oyun testleriyle yeniden dengelenmeye açık.
- Gece-gündüz yalnızca ışıktır: mevsim, güneşin yılda değişen doğuş/batışı yok; simülasyon
  gece ile gündüzü ayırmaz (saatlik yolculuk profilleri dışında).
- Görsel araçlar: aynı anda en çok 700 (küçük ekranda 280) çizilir; çok uzaktan bakınca
  otomobiller gizlenir. Araçlar birbirini beklemez, kavşakta durmaz (akım ortalamasının
  görüntüsüdür).

## Simülasyon

- Haneler bütün olarak modellenir (kişi sayısı, yaş grupları, çalışanlar); yaşlanma, doğum,
  ölüm ve hane bölünmesi yok.
- Kredi ya da borç alma yok. Bütçe eksiye düşebilir; uyarı verilir, hiçbir yapı otomatik
  silinmez, eksi bütçe ekonomi etkenini düşürür.
- Mutluluk etkenlerinin ağırlıkları ve vergi eşikleri (`src/game/sim/balance.ts`) oyun
  testleriyle yeniden dengelenmeye açık.
- Hizmet yapıları kapasite aşımında kapsamı zayıflatır ama sıra ya da bekleme süresi
  modellenmez.
- "İşe ulaşamayan" sayısı iş eşleştirmesinin ürünüdür ve kayda yazılmaz: bir kayıt açılınca
  ilk oyun saatindeki eşleştirmeyle yeniden hesaplanır; o saate kadar şehir panelinde satır
  görünmez.

## Arayüz ve araçlar

- Geri al / yinele yok.
- Telefonda bilgi katmanı lejantının açıklama satırı yer kazanmak için gizlidir (`.legend > p`,
  Aşama 2'den beri); sayılı öğeler görünür.
- Bilgi katmanları bir seferde tek hizmet türünü gösterir (kapsam katmanında hizmet seçilir).
- Ses ve müzik yok (Aşama 7; kodla üretilecek).

## Test ve geliştirme

- Uçtan uca testler sırayla ve tek önizleme sunucusuyla koşar: on bir test ~56 dk (2026-12-17).
  Başsız tarayıcı WebGL'i yazılımla (SwiftShader) çizdiği için 1440×900 masaüstü testleri uzun
  sürer: raylı sistemler senaryosu ~20,9 dk (telefonda ~8,0), yerleşim ~7,9 dk (390×844'te ~3,0,
  360×740'ta ~2,3), ulaşım senaryosu ~5,6 dk (telefonda ~2,4), yaşayan şehir ~2,9 dk, hat
  düzenleyicisi ~1,9 dk (telefonda ~0,9), duman ~0,6 dk. Testler arası durum paylaşılmadığından
  ileride paralel koşturulabilir.
- Yerleşim testleri fareyle koşar; dokunmatik giriş (dokun, sürükle, "Döndür" ve "Kur" onayı) raylı
  sistemler, ulaşım ve hat düzenleyicisi telefon senaryolarında (390×844) denenir. Geniş dokunmatik
  ekran (761 px ve üstü: tablet, dokunmatik dizüstü) için ayrı senaryo yok: orada yerleştirme onayı
  lejantın üstünde durur ve dokunulabilir kalır, ama açık bir lejantın bir kısmını örtebilir.
- Bir düğme başka bir parçanın altında kalırsa uçtan uca test uzun süre sınırını beklemeden 60 sn
  içinde, örten parçanın adıyla düşer (`playwright.config.ts` → `actionTimeout`).
- Uçtan uca şehir testi ay sonuna kadar beklememek için `?test` kancasıyla oyunun kendi
  adımlarını hızlıca çalıştırır; yapı, hat, boru ve yol kurulumu gerçek fare araçlarıyladır.
