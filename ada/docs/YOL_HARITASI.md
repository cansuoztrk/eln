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

## Aşama 2 — Yaşayan ada (sırada)

- [ ] Zaman akışı: takvim, gün/ay, duraklat ve hız (1×, 2×, 3×)
- [ ] Vatandaşlar: konutlara taşınma, iş yerleri, nüfus
- [ ] Gelir (vergi, ticaret) ve aylık bakım giderleri; bütçe raporu
- [ ] Elektrik ve su şebekesi, hizmet kapsamı (okul, hastane, itfaiye, polis yarıçapları)
- [ ] Mutluluk ve talep göstergeleri
- [ ] Yapı panellerinde kapasite yerine gerçek kullanım

## Aşama 3 — Ulaşım

- [ ] Feribot hatları (iskeleler arası), adalar arası köprüler
- [ ] Otobüs, tren ve metro hatları
- [ ] Araç ve yaya trafiği

## Aşama 4 — Atmosfer

- [ ] Gece-gündüz döngüsü (yapı pencerelerinin gece ışıkları gölgelendiricide hazır)
- [ ] Hava durumu
- [ ] Olaylar, görevler, başarımlar
- [ ] Kodla üretilen sesler ve müzik (hazır ses dosyası yok)

## Bilinen sınırlamalar

- WebGL 2 gerekir; yoksa açılışta açık bir hata iletisi gösterilir.
- Geri al / yinele yok.
- Kayıtlar tarayıcıda; tarayıcı verisi silinirse kaybolur (dosyaya aktarma önerilir).
- Derlenmiş paket yaklaşık 1 MB (gzip ~290 KB), büyük kısmı three.js.
