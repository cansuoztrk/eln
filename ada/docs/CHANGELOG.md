# ADA — Sürüm notları

## 0.2.0 — Aşama 2: Yaşayan Şehir (2026-12-02)

### Eklenenler

- **Zaman:** 01.01.2026 00:00'dan başlayan gerçek takvim; sabit 10 dakikalık simülasyon
  adımı; duraklat, 1×, 2×, 3× (Boşluk, Shift+0–3); Ayarlar'da gün uzunluğu (1, 2, 5, 10 dk;
  varsayılan 5). Sekme arka plandan dönünce zaman sıçramaz. Pencereler açıkken zaman durur
  (istatistik penceresi hariç).
- **Nüfus ve haneler:** elektriği ve suyu olan konutlara hane hane taşınma; aile, genç
  yetişkin, öğrenci ve emekli haneleri; eğitim düzeyi ve yaş grupları; kapasite asla aşılmaz.
- **İstihdam:** çalışanlar aynı adadaki, çalışan en yakın iş yerine yerleşir; personel oranı
  hizmet kapasitesini etkiler.
- **Mutluluk:** 11 etkenden ağırlıklı ortalama, saatte %10 yaklaşan yavaş değişim, şehir
  panelinde açıklamalı etken listesi. Nüfus yokken "—" gösterilir. Mutsuz haneler zamanla
  ayrılır.
- **Ekonomi:** konut ve ticari vergi (%0–25), yapı bakımı, elektrik/su üretim gideri, kamu
  hizmeti işletme gideri, yol/hat/boru bakımı. Saatlik birikim, ay sonu hesabı ve raporu,
  ay sonu tahmini, düşük bütçe uyarısı. Hiçbir yapı otomatik silinmez.
- **Elektrik:** Şebeke aracı (N) ile hat döşeme/kaldırma; bağlı bileşenler, bitişik yapıların
  iletimi, öncelik sınıflarıyla kesinti; kodla çizilen direkler ve sarkık teller.
- **Su:** su pompası (yeni yapı), arıtma tesisi ve su deposu; yer altı boruları; elektrik–su
  bağı (pompa ve arıtma elektrik, santral su ister).
- **Hizmet kapsamı:** yarıçap, etkin kapasite (personelle) ve yük; aynı ada sınırı; kuş uçuşu
  uzaklık yolculuk süresi diye sunulmaz.
- **Bilgi katmanları (L):** elektrik, su, hizmet kapsamı, nüfus yoğunluğu, konut doluluğu,
  mutluluk; her biri simgeli ve sayılı lejantla.
- **Şehir istatistikleri (C):** Genel, Ekonomi, Enerji, Su, Hizmetler, Nüfus sekmeleri;
  gerçek günlük örneklerden ve ay raporlarından grafikler, her grafiğin tablo görünümü.
- **HUD:** tarih, saat, hız, para, nüfus, mutluluk ve altyapı göstergeleri; ekonomi, şehir ve
  altyapı panelleri; yapı ayrıntılarında çalışma durumu, elektrik, su, sakinler, personel ve
  aylık para; inşa menüsünde bakım, gereksinim ve hizmet değerleri.
- **Kayıt sürümü 2:** zaman, hız, haneler, rastgele üreteç, birikim, raporlar, örnekler,
  vergiler, depolar, hat ve borular. Kayıt listesinde oyun tarihi ve nüfus.
- **Testler:** zaman, nüfus, ekonomi, elektrik, su, hizmet, bilgi katmanı, kayıt v2, model ve
  Türkçe ek birim testleri; panelde yalnızca simüle edilen değerlerin görünmesi; 15 adımlı
  uçtan uca şehir testi; masaüstü ve telefon yerleşim testi.
- **Performans ölçümü:** `npm run bench` üç boyutta kent kurup saat başı adımın süresini
  yazar (büyük kent ~28.800 kişi: ~10 ms; çok büyük ~72.000 kişi: ~25–30 ms). Mutluluk hesabı
  hane başına nesne üretmez.

### Değişenler

- Yapı panellerindeki konut/iş/elektrik/su değerleri artık gerçek kullanımı gösterir.
- İnşa menüsü ve yapı paneli yalnızca simülasyonun kullandığı değerleri gösterir: hiçbir
  sistemi etkilemeyen ziyaretçi, öğrenci ve hasta kapasitesi satırları kaldırıldı (veri
  Aşama 3 için katalogda duruyor).
- İngilizce üst etiketler `lang="en"` taşır; Türkçe büyük harf kuralı "City"yi "CİTY" yapmaz.
- Yardım penceresi Aşama 2'nin durumunu, yeni kısayolları (Boşluk, Shift+0–3, N, L, C) ve
  şebeke aracını anlatır.
- Belgeler: `docs/MIMARI.md` → `docs/ARCHITECTURE.md`, `docs/YOL_HARITASI.md` →
  `docs/ROADMAP.md`; yeni `GAME_SYSTEMS.md`, `CHANGELOG.md`, `TODO.md`.

### Uyumluluk

- Aşama 1 (sürüm 1) kayıtları ve dışa aktarma dosyaları açılır; şehir 01.01.2026'da boş
  nüfusla başlar. Daha yeni bir sürümün kaydı anlaşılır bir iletiyle reddedilir; hiçbir
  kayıt sessizce silinmez.

## 0.1.0 — Aşama 1: Altyapı ve kurma

- Tohumdan üretilen takımadalar, izometrik görünüm, 42 yapı ve kodla üretilen modeller,
  yollar, arazi araçları, ada keşfi, bütçe, kayıt sistemi, Türkçe arayüz, masaüstü ve
  dokunmatik kontroller.
