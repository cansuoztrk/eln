# ADA — Açık işler

Aşama 2 sonunda bilinen eksikler, sınırlamalar ve iyileştirme fikirleri. Burada yazanlar
oyunda **yoktur**; arayüz de varmış gibi göstermez. Tamamlanan iş buradan silinip
[`CHANGELOG.md`](CHANGELOG.md)'ye yazılır.

## Performans

- **Saat başı adım büyük kentte uzuyor.** `npm run bench` ölçümü: ~28.800 kişide ~10 ms,
  ~72.000 kişide ~25–30 ms (en kötü ~38 ms). 3× hızda saat başı ~4 saniyede bir gelir; çok
  büyük kentte bu, birkaç saniyede bir bir karelik takılma demektir. Büyük kentte kabaca
  dağılım: mutluluk ~%30, gelir-gider oranları (`EconomySystem.rates`, her saat bütün
  haneler ve yapılar) ~%25, hizmet kapsamı ~%20, şebeke çözümü ~%8, özet yayını ~%7.
  Olası adımlar (sonuç değişmemeli; parmak izi karşılaştırmasıyla doğrulanır):
  - `rates()` sonucunu haneler, yapılar ya da vergiler değişmedikçe önbellekte tutmak;
  - hizmet kapsamını yalnızca yapı, hane ya da şebeke durumu değişince yeniden hesaplamak;
  - hane işini saat başına toplamak yerine 10 dakikalık adımlara dilimlemek;
  - simülasyonu bir Web Worker'a taşımak (kayıt biçimi zaten düz veri).
- Derlenmiş paket ~1,2 MB (gzip ~335 KB), büyük kısmı three.js. İstatistik penceresi ve
  menü ekranları ayrı parçalara bölünerek ilk yükleme küçültülebilir.

## Ulaşım (Aşama 3)

- Uzaklıklar kuş uçuşu ölçülür: hizmet kapsamı ve iş eşleştirme yol ağından bağımsızdır.
  Yolun tek etkisi, yolsuz konutun konut niteliği cezasıdır. Hizmet kapsamı uzaklığı
  `ServiceCoverageSystem`'deki değiştirilebilir `Accessibility` modelinden
  (`EUCLIDEAN_ACCESS`) gelir; iş eşleştirmede en yakın iş yeri ise `EmploymentSystem.assign`
  içinde düz mesafeyle seçilir. Yol ağı gelince ikisi aynı uzaklık modeline bağlanmalı.
- İskele, liman, istasyon ve havalimanı iş yeri olarak çalışır, bakım öder, elektrik ve su
  tüketir; yolcu ya da yük taşımaz.
- Katalogdaki ziyaretçi kapasiteleri (ve okul/hastane için öğrenci/hasta sayıları) hiçbir
  sistemde kullanılmıyor; bu yüzden panellerde gösterilmiyor. Yolculuklarla birlikte
  kullanılacaklar.
- Otobüs durağının katalogda bir yarıçapı var ama bir hizmet türü yok; kapsam üretmez.

## Simülasyon

- Haneler bütün olarak modellenir (kişi sayısı, yaş grupları, çalışanlar); yaşlanma, doğum,
  ölüm ve hane bölünmesi yok.
- Kredi ya da borç alma yok. Bütçe eksiye düşebilir; uyarı verilir, hiçbir yapı otomatik
  silinmez, eksi bütçe ekonomi etkenini düşürür.
- Mutluluk etkenlerinin ağırlıkları ve vergi eşikleri (`src/game/sim/balance.ts`) oyun
  testleriyle yeniden dengelenmeye açık.
- Hizmet yapıları kapasite aşımında kapsamı zayıflatır ama sıra ya da bekleme süresi
  modellenmez.

## Arayüz ve araçlar

- Geri al / yinele yok.
- Bilgi katmanları bir seferde tek hizmet türünü gösterir (kapsam katmanında hizmet seçilir).
- Ses ve müzik yok (Aşama 4; kodla üretilecek).

## Test ve geliştirme

- Uçtan uca testler sırayla ve tek önizleme sunucusuyla koşar (~8 dk; yerleşim testi ~5 dk).
  Testler arası durum paylaşılmadığından ileride paralel koşturulabilir.
- Uçtan uca şehir testi ay sonuna kadar beklememek için `?test` kancasıyla oyunun kendi
  adımlarını hızlıca çalıştırır; yapı, hat ve boru kurulumu gerçek fare araçlarıyladır.
