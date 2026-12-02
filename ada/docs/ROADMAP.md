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

## Aşama 3 — Ulaşım

- [ ] Feribot hatları (iskeleler arası), adalar arası köprüler
- [ ] Otobüs, tren ve metro hatları
- [ ] Araç ve yaya trafiği, yolculuklar (katalogdaki ziyaretçi kapasiteleri burada kullanılacak)
- [ ] Hizmet ve iş uzaklığının kuş uçuşu yerine yol ağından ölçülmesi (hizmet kapsamı
  uzaklığı değiştirilebilir `Accessibility` modelinde; iş eşleştirmesi de ona bağlanmalı)

## Aşama 4 — Atmosfer

- [ ] Gece-gündüz döngüsü (yapı pencerelerinin gece ışıkları gölgelendiricide hazır)
- [ ] Hava durumu
- [ ] Olaylar, görevler, başarımlar
- [ ] Kodla üretilen sesler ve müzik (hazır ses dosyası yok)

## Bilinen sınırlamalar

- WebGL 2 gerekir; yoksa açılışta açık bir hata iletisi gösterilir.
- Geri al / yinele yok.
- Kayıtlar tarayıcıda; tarayıcı verisi silinirse kaybolur (dosyaya aktarma önerilir).
- Uzaklıklar kuş uçuşu ölçülür; yol ağı, yolculuk ve trafik Aşama 3'tedir. Hizmet ve iş
  seçimi bu yüzden yol bağlantısından bağımsızdır (yolsuz konut yalnızca konut niteliğinde
  ceza alır).
- Ulaşım yapıları (iskele, liman, istasyon, havalimanı) iş yeri olarak çalışır, bakım öder,
  elektrik ve su tüketir; henüz yolcu ya da yük taşımaz.
- Çok büyük bir kentte (~72.000 kişi) saat başı adım ~30 ms sürer: 3× hızda birkaç saniyede
  bir, bir karelik takılma. Ölçüm ve öneriler [`GAME_SYSTEMS.md`](GAME_SYSTEMS.md#performans).
- Derlenmiş paket yaklaşık 1,2 MB (gzip ~335 KB), büyük kısmı three.js.

Ayrıntılı açık işler: [`TODO.md`](TODO.md) · sürüm notları: [`CHANGELOG.md`](CHANGELOG.md)
