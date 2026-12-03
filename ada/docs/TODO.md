# ADA — Açık işler

Aşama 3 sonunda bilinen eksikler, sınırlamalar ve iyileştirme fikirleri. Burada yazanlar
oyunda **yoktur**; arayüz de varmış gibi göstermez. Tamamlanan iş buradan silinip
[`CHANGELOG.md`](CHANGELOG.md)'ye yazılır.

## Performans

- **Saat başı adım çok büyük kentte uzun.** `npm run bench`: ~72.000 kişide olağan saat ortanca
  ~23–29 ms, en kötü ~34–43 ms (Aşama 2 ile aynı düzeyde; ~28.800 kişide ~8 ms). 3× hızda saat
  başı ~4 saniyede bir gelir; çok büyük kentte bu, birkaç saniyede bir bir karelik takılma
  demektir. Dağılım (72.000 kişi): mutluluk ~%34, gelir-gider oranları (`EconomySystem.accrue` →
  `rates`, her saat bütün haneler ve yapılar) ~%24, hizmet kapsamı ~%18, şebeke çözümü ~%6, özet
  yayını ~%6.
- **Gün sonu adımı:** ~72.000 kişide ~65–85 ms (günün trafik ataması ve tıkanıklık çarpanları;
  hat geliri ihmal edilebilir), 3× hızda ~100 saniyede bir.
- Olası adımlar (sonuç değişmemeli: haneler, trafik hacimleri ve çarpanlar eski kodla bire bir
  aynı çıkmalı; bunu bir test denetlemeli):
  - `rates()` sonucunu haneler, yapılar ya da vergiler değişmedikçe önbellekte tutmak;
  - hizmet kapsamını yalnızca yapı, hane, yol ya da şebeke durumu değişince yeniden hesaplamak;
  - hane işini saat başına toplamak yerine 10 dakikalık adımlara dilimlemek;
  - gün sonu atamasını günün son saatlerine yaymak;
  - simülasyonu bir Web Worker'a taşımak (kayıt biçimi zaten düz veri). Bugünkü ölçümler bunu
    gerektirmiyor (`GAME_SYSTEMS.md` → Performans).
- Derlenmiş ana paket ~1,37 MB (gzip ~398 KB; Aşama 2'de ~1,2 MB / ~335 KB) ve Vite'ın 1.200 kB
  uyarı sınırını aşıyor (derlemede uyarı görünür). Kaynak haritasına göre kabaca three.js %29,
  React %16, oyunun kendi kodu (oyun mantığı, arayüz, çizim) %42. İstatistik penceresi, yardım ve
  menü ekranları ayrı parçalara bölünerek ilk yükleme küçültülebilir.

## Ulaşım

Sıralı plan [`ROADMAP.md`](ROADMAP.md)'de (Aşama 4–6); nereden başlanacağı
[`TRANSPORT_SYSTEM.md`](TRANSPORT_SYSTEM.md#yeni-bir-ulaşım-türü-eklemek)'de.

- Liman, tren istasyonu, metro istasyonu ve havalimanı iş yeri olarak çalışır, bakım öder,
  elektrik ve su tüketir; yolcu ya da yük taşımaz. `MODES`'ta tramvay, metro, banliyö treni,
  hızlı tren, hava yolu ve deniz otobüsü tanımlıdır ama kapalıdır (`available: false`).
- Trafik saatlik ortalama akımdır; araç araç kuyruk, şerit değiştirme, otopark kapasitesi ve
  tek yönlü yol yok. Kavşak gecikmesi kol sayısına ve yol türüne bağlı sabit bir süredir
  (trafik ışığı yok).
- Otoyolun giriş vermemesi dışında bağlantı rampası ya da katlı kavşak kuralı yok.
- Taksi yalnızca ulaşım biçimi seçiminde ve görsel araç olarak var; taksi filosu ve durağı yok.
- Ticari ve yük aracı yolculukları trafikte sayılır; yük ekonomisi (tedarik, depo, liman
  kargosu) yok.
- Bilet ücreti biçim başınadır (otobüs, feribot); hat başına ücret, aktarma indirimi ya da
  abonman yok. Seferler 06.00–23.00 arasıdır; gece hattı yok.
- Hat düzenlemede durak yalnızca sona eklenir ya da listeden çıkarılır (son adım geri alınabilir);
  iki durağın arasına durak eklemek ve durak sırasını sürükleyerek değiştirmek yok.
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
- Bilgi katmanları bir seferde tek hizmet türünü gösterir (kapsam katmanında hizmet seçilir).
- Ses ve müzik yok (Aşama 7; kodla üretilecek).

## Test ve geliştirme

- Uçtan uca testler sırayla ve tek önizleme sunucusuyla koşar: altı test ~18,5 dk (2026-12-03).
  Başsız tarayıcı WebGL'i yazılımla (SwiftShader) çizdiği için 1440×900 masaüstü testleri uzun
  sürer: yerleşim ~6,3 dk, ulaşım senaryosu ~4,9 dk (telefonda ~2,2 ve ~1,9 dk), yaşayan şehir
  ~2,5 dk, duman ~0,5 dk. Testler arası durum paylaşılmadığından ileride paralel koşturulabilir.
- Uçtan uca şehir testi ay sonuna kadar beklememek için `?test` kancasıyla oyunun kendi
  adımlarını hızlıca çalıştırır; yapı, hat, boru ve yol kurulumu gerçek fare araçlarıyladır.
