# ADA — Yol haritası

Her aşama bittiğinde test edilir; yarım kalan bir şey varmış gibi gösterilmez. Arayüzde
yalnızca çalışan düğmeler ve gerçek değerler bulunur.

## Aşama 1 — Altyapı ve kurma (tamamlandı)

- [x] Vite + React + TypeScript + three.js projesi, Zustand durum deposu
- [x] Ana menü: logo, yeni oyun, kayıtlı oyunlar, ayarlar, oyuna devam et
- [x] Tohumdan takımada üretimi (3 boyut, 4 iklim), ada bölgeleri ve keşif bedelleri
- [x] İzometrik kamera: kaydırma, yakınlaşma, döndürme, mini harita
- [x] Yapı kataloğu (42 yapı, 6 kategori) ve kodla üretilen modeller
- [x] Yerleştirme kuralları, önizleme, döndürme; yollar; arazi araçları
- [x] Bütçe ve işlem defteri
- [x] Kayıt sistemi (IndexedDB, otomatik kayıt, dosyaya aktarma/alma)
- [x] Masaüstü, tablet ve telefon yerleşimleri; dokunmatik kontroller
- [x] Birim testleri ve uçtan uca duman testi

## Aşama 2 — Yaşayan şehir (tamamlandı, sürüm 0.2)

- [x] **2.1 Zaman:** 01.01.2026'dan başlayan gerçek takvim, sabit 10 dakikalık adım,
  duraklat / 1× / 2× / 3×, ayarlanabilir gün uzunluğu (varsayılan 5 gerçek dakika), arka
  plandan dönüşte sıçramama, gün/ay olayları, HUD'da tarih ve saat, kayıtta zaman
- [x] **2.2 Nüfus:** hane hane taşınma (aile, genç yetişkin, öğrenci, emekli), kapasite
  sınırı, eğitim ve yaş grupları, istihdam (aynı adada en yakın çalışan iş yeri)
- [x] **2.3 Mutluluk:** 11 etken, ağırlıklı ortalama, yavaş değişim, açıklamalı etken
  listesi, nüfus yokken "—", mutsuz hanelerin ayrılması
- [x] **2.4 Ekonomi:** konut ve ticari vergi, bakım ve üretim giderleri, saatlik birikim,
  ay sonu hesabı ve raporu, ay sonu tahmini, düşük bütçe uyarısı; hiçbir yapı otomatik
  silinmez
- [x] **2.5 Elektrik:** hat aracı, bağlı bileşenler, bitişik yapıların iletimi, öncelikli
  kesinti, elektrik katmanı, kodla çizilen direkler ve teller
- [x] **2.6 Su:** pompa, arıtma, depo; borular, su katmanı, elektrik–su bağı
- [x] **2.7 Hizmetler ve görünümler:** yarıçap + kapasite + personelle kapsam, 6 bilgi
  katmanı ve sayılı lejantlar, panellerde yalnızca simüle edilen gerçek değerler, 6 sekmeli
  şehir istatistikleri
- [x] **2.8 Kayıt ve test:** kayıt sürümü 2 (sürüm 1 kayıtları açılır), birim testleri,
  15 adımlı uçtan uca şehir testi, masaüstü ve telefon yerleşim testi, performans ölçümü
  (`npm run bench`), belgeler

## Aşama 3 — Ulaşım, trafik ve bağlantılı şehirler (tamamlandı, sürüm 0.3)

Ayrıntılar: [`TRANSPORT_SYSTEM.md`](TRANSPORT_SYSTEM.md) · kayıt: [`SAVE_FORMAT.md`](SAVE_FORMAT.md)

- [x] **3.0 Başlangıç denetimi:** mimari incelemesi ve performans referansı (Aşama 2 kodunda
  72.000 kişide saat başı adım ortanca 26,1 ms, en kötü 41,7 ms)
- [x] **3.1 Yol ağı:** beş yol türü (yerel yol, şehir yolu, ana arter, geniş bulvar, otoyol), tür
  değiştirme ve yükseltme, üç köprü türü (kiriş, kemer, asma), yol karelerinden türetilen grafik
  (kavşak, çıkmaz, kesim), yapıların yol giriş noktaları, yol kaldırınca kopacak yapıların önizlemesi
- [x] **3.2 Rota motoru:** süre modelleri (otomobil, otobüs, yürüme), A*, hedefe köklü Dijkstra
  ağaçları ve bellek sınırlı önbellek, rota başarısızlık nedenleri
- [x] **3.3 Hizmet ve iş erişimi:** hizmet alanı ve iş eşleştirmesi kuş uçuşu yerine yol ağında
  dakikayla ölçülür; yolu olmayan yapı hiçbir yere ulaşmaz; feribot iş yolculuğuna sayılır,
  hizmet erişimine sayılmaz
- [x] **3.4 Trafik:** gerçek talepten yolculuklar (iş, okul, hastane, alışveriş, eğlence, turist,
  ticari ve hizmet araçları), yürüme/otomobil/taksi/toplu taşıma seçimi, çok yollu atama, BPR
  gecikmesi, gün sonu tıkanıklık çarpanları, 30 günlük trafik geçmişi
- [x] **3.5 Otobüs:** duraklar, hat aracı (gidiş-dönüş ya da halka), sefer aralığı, sefer saatleri,
  araç sayısı, kapasite ve binemeyen yolcu, kalabalık cezası, bilet geliri ve işletme gideri
- [x] **3.6 Feribot:** terminaller, deniz yolu ızgarası, ara noktalar, köprü altı yüksekliği,
  adalar arası yolculuk ve iş
- [x] **3.7 Arayüz ve görünüm:** yol/köprü ve hat araçları, yol ve hat ayrıntıları, Ulaşım paneli,
  istatistiklerde Ulaşım sekmesi, yedi ulaşım bilgi katmanı; yol türlerinin ve köprülerin kodla
  çizimi, kaldırımlar, kavşaklar; simülasyonun akımlarından doğan otomobil, taksi, servis aracı,
  kamyon, acil ve belediye araçları, otobüs ve feribotlar; gece-gündüz ışığı ve farlar (yalnızca
  görünüm)
- [x] **3.8 Kayıt, test, performans:** kayıt sürümü 3 (sürüm 1–2 kayıtları açılır), ulaşım birim
  testleri, 19 adımlı uçtan uca ulaşım senaryosu (masaüstü ve telefon), gün sonu ölçümü ve
  iyileştirmesi

## Aşama 4 — Raylı sistemler, metro, tren ve havacılık (tamamlandı, sürüm 0.4)

Ayrıntılar: [`RAIL_AND_AVIATION_SYSTEM.md`](RAIL_AND_AVIATION_SYSTEM.md) · kayıt: [`SAVE_FORMAT.md`](SAVE_FORMAT.md)

- [x] **4.0 Başlangıç denetimi:** Aşama 3 kodundan alınan belirlenimcilik izi (nüfus, bütçe, haneler,
  istihdam, trafik, hat yükleri, kayıt), ölçümde bölüm dökümü, sonucu değiştirmeyen hızlandırmalar,
  geç yüklenen pencereler ve ayrı three.js / React paketleri; hatta iki durağın arasına durak ekleme,
  hat başına sefer saatleri ve gece seferi
- [x] **4.1 Ortak ray çekirdeği:** veriyle tanımlı yedi ray türü (çift ve tek hatlı tramvay, metro
  tüneli, banliyö, hızlı tren, taksi yolu, pist) ve dört raylı araç; yüzey ve tünel katmanları,
  çizim kuralları (viraj sınırı, makas, kesişme, yolla ilişki, viyadük, su üstünde ray köprüsü),
  yönlü ray rotası, ivme–fren–viraj sınırlı hız profilinden süre, istasyon peronları, ortak depo
  yerleri, satın alınan araçlarla hat planı
- [x] **4.2 Tramvay:** yolla paylaşılan ve ayrı raylar, duraklar ve istasyonlar, tek hatlı kesimler;
  ray aracı (önizleme, bedel, bakım, kaldırma), kodla çizilen raylar, katener, viyadük ve ray
  köprüleri; gerçek hız profiliyle giden kodla üretilmiş trenler
- [x] **4.3 Metro:** tünel katmanı, yer altı istasyonları, sokaktan girişler, depolar, metro
  araçlarında kendiliğinden açılan yer altı görünümü
- [x] **4.4 Banliyö treni** ve **4.5 hızlı tren:** gar ve istasyonlar, şehirler arası gar (iki türe
  durak), koridor rayının hızlı tren rayına yükseltilmesi, durak aralığı uyarısı; hat aracında araç
  sayısı, gereken araç, etkin sefer aralığı, depo yeri, uyarılar; hat ayrıntısında araç alıp satma
- [x] **4.6 Havacılık:** pist, taksi yolları, terminal, park yeri, kule ve hazır bölgesel havalimanı;
  havalimanı kompleksinin gerçek parçalardan çözümü; üç uçak türü, yedi harita dışı varış noktası,
  uçuş hatları, günlük tarife ve pist kuyruğu, talep, kalkış/varış panosu; itme, taksi, kalkış,
  iniş ve park yerine dönen kodla üretilmiş uçaklar
- [x] **4.7 Çok türlü yolculuk:** üç tercih profili (zamanı değerli, tutumlu, rahatına düşkün), aktarmalı
  yolculuk (aktarma süresi, her binişte bilet), aktarma merkezleri, istasyon kalabalığı ve bildirimi
- [x] **4.8 Ekonomi ve arayüz:** tür başına ay hesabı kalemleri (bilet, işletme, çekiş elektriği,
  altyapı, havalimanı yolcu geliri), istatistiklerde beş tür bölümü, aktarma merkezleri ve toplam
  yolculuk; sekiz yeni bilgi katmanı
- [x] **4.9 Kayıt, test, performans:** kayıt sürümü 4 (sürüm 1–3 kayıtları açılır), raylı ve hava
  ulaşımlı ölçüm kentleri (7.200 / 28.800 / 72.000 kişi) ve gün sonu hızlandırması (sonuç bit
  düzeyinde aynı), 29 adımlı uçtan uca senaryo (masaüstünde fareyle, telefonda dokunmayla),
  360×740 yerleşim testi

## Sıradaki aşamalar

Aşama 4'te bilerek yapılmayanlar, birbirine dayandıkları sırayla. Ulaşımla ilgili olanlar ortak
mimariyi (`MODES`, `CostModel`, `planLine`, `RailNetwork`, durak ağı) kullanır; nereden
başlanacağı [`TRANSPORT_SYSTEM.md`](TRANSPORT_SYSTEM.md#yeni-bir-ulaşım-türü-eklemek)'de.

### Aşama 4'ten kalanlar

- [ ] Deniz otobüsü (`MODES`'ta tanımlı, kapalı)
- [ ] Uçuşun varış tarafındaki kara yolculuğu (havalimanından son varış noktasına tren, otobüs ya da otomobil)
- [ ] Ulaşım yapılarında yükseltme seçenekleri (durak → istasyon, kapasite)

### Aşama 5 — Trafik yönetimi ve sinyalizasyon

- [ ] Gelişmiş tren sinyalizasyonu (blok kesimler, ray kapasitesi; bugün her hat yalnızca kendi tek
  hatlı kesimlerine göre en kısa sefer aralığı alır, aynı rayı kullanan hatlar birbirini beklemez)
- [ ] Trafik ışıkları ve kavşak türleri (bugün kavşak gecikmesi sabit bir süredir)
- [ ] Karmaşık kavşaklarda ışık süresi optimizasyonu
- [ ] Otoyol bağlantı rampaları ve katlı kavşaklar
- [ ] Taksi filosu ve durakları (taksi bugün yalnızca ulaşım biçimi seçiminde ve görsel araç olarak var)

### Aşama 6 — Yük ve lojistik

- [ ] Gelişmiş kargo ve lojistik ekonomisi: sanayi tedarik zinciri, liman ve yük gemileri, yük
  treni, depolar (yük aracı talebi bugün yalnızca trafikte sayılır)

### Aşama 7 — Atmosfer ve olaylar

- [x] Gece-gündüz döngüsü (Aşama 3'te; yalnızca görünüm, simülasyonu etkilemez)
- [ ] Hava durumu (ör. fırtınada feribot seferleri, yağmurda yol hızı)
- [ ] Doğal afetler (acil hizmetler yol ağı üzerinden ulaşır)
- [ ] Olaylar, görevler, başarımlar
- [ ] Kodla üretilen sesler ve müzik (hazır ses dosyası yok)

### Aşama 8 — Paylaşım

- [ ] Online şehir paylaşımı
- [ ] Çok oyunculu mod

Bu ikisi bir sunucu ister; bugünkü "dış ağ isteği yok" kuralının bilinçli olarak değiştirilmesini
gerektirir (ayrı bir karar).

## Bilinen sınırlamalar

- WebGL 2 gerekir; yoksa açılışta açık bir hata iletisi gösterilir.
- Geri al / yinele yok.
- Kayıtlar tarayıcıda; tarayıcı verisi silinirse kaybolur (dosyaya aktarma önerilir).
- Liman iş yeri olarak çalışır; yük taşımaz (Aşama 6). İstasyonlar, garlar ve havalimanları
  Aşama 4'ten beri yolcu taşır.
- Sinyalizasyon yok: bir raylı hattın kapasitesini sefer aralığı, araç sayısı, kendi tek hatlı
  kesimlerindeki en kısa aralık ve depo yeri belirler; aynı rayı kullanan farklı hatların trenleri
  birbirini beklemez (Aşama 5). Uçuşlar haritadaki başka bir havalimanına ya da harita dışındaki
  yedi şehirden birine gider; harita dışındaki şehirler yalnızca uçuşun yönünü, uzaklığını ve talep
  payını belirler.
- Trafik saatlik ortalama akımdır (araç araç simülasyon değil); haritadaki araçlar bu akımlardan
  doğan görsel örneklerdir ve simülasyonu değiştirmez. Aynı anda en çok 700 araç (küçük ekranda
  280) çizilir; çok uzaktan bakınca otomobiller gizlenir, otobüs ve feribotlar sade biçimde kalır.
- Kavşak gecikmesi kol sayısına ve yol türüne bağlı sabit bir süredir (trafik ışığı ya da öncelik
  kuralı yok); şerit değiştirme, otopark kapasitesi ve tek yönlü yol yok.
- Performans ölçümleri ve çok büyük kentteki saat başı adım süresi:
  [`GAME_SYSTEMS.md`](GAME_SYSTEMS.md#performans).
- Derlenmiş paketin büyük kısmı three.js'tir (boyut: [`CHANGELOG.md`](CHANGELOG.md)).

Ayrıntılı açık işler: [`TODO.md`](TODO.md) · sürüm notları: [`CHANGELOG.md`](CHANGELOG.md)
