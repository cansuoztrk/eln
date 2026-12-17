# ADA — Yaşayan Takımadalar (çalışma notları)

Bu klasör depodaki ELNARE sitesinden **bağımsız** bir Vite + React 19 + TypeScript (strict) +
three.js + Zustand projesidir. Kökteki Next.js uygulamasıyla kod, bağımlılık ya da yapılandırma
paylaşmaz; kökün `CLAUDE.md` kuralları (Supabase, içerik, Eln'e dair kurallar) bu oyuna
uygulanmaz, kökün yapılandırmasına da dokunulmaz.

| Belge | Ne zaman okunur |
| --- | --- |
| `README.md` | Oynanış, kontroller, komutlar, sürüm durumu |
| `docs/ARCHITECTURE.md` | Katmanlar, kare döngüsü, simülasyon sistemleri, kayıt, test kancası |
| `docs/GAME_SYSTEMS.md` | Bir sistemin gerçekte nasıl hesaplandığı, testler, performans ölçümü |
| `docs/TRANSPORT_SYSTEM.md` | Yol ağı, rota, trafik, otobüs, feribot, ortak durak ağı; yeni ulaşım türü ekleme adımları |
| `docs/RAIL_AND_AVIATION_SYSTEM.md` | Ray türleri, tramvay, metro, banliyö, hızlı tren, havalimanı ve uçuşlar, tercih profilleri |
| `docs/SAVE_FORMAT.md` | Kayıt biçiminin alanları, eski sürümlerin yüklenmesi, biçim değiştirme adımları |
| `docs/ROADMAP.md` · `docs/TODO.md` | Ne bitti, ne açık, bilinen sınırlamalar |
| `docs/CHANGELOG.md` | Sürüm notları (iş bitince buraya yazılır) |

## Değişmez kurallar

1. **Bütün görsel ve sesler kodla üretilir.** Hazır görsel, doku, model, sprite, font, ses ya da
   müzik dosyası eklenmez; dış ağ isteği yapılmaz; analitik/izleme yoktur.
2. **Sahte istatistik, dekoratif sistem, çalışmayan düğme yok.** Arayüzdeki her sayı
   simülasyonun o anki durumundan ya da kaydedilmiş geçmişinden gelir; tahminler "tahmin"
   diye yazılır. Panellerde yalnızca simülasyonun kullandığı katalog değerleri görünür
   (`src/ui/format.ts` → `SHOWN_STATS`, bir birim testi denetler). Uzaklık hiçbir yerde
   yolculuk süresi diye sunulmaz.
3. **Nüfus 0 iken mutluluk gösterilmez ("—")**; hiçbir yapı otomatik silinmez; kayıtlar
   sessizce silinmez.
4. **Simülasyon belirlenimcidir.** Rastgelelik yalnızca kayda yazılan `SimRng`'den gelir;
   hane sırası kimliğe göredir. Kaydet → yükle → devam, kesintisiz devamla aynı sonucu verir
   (`tests/save-v2.test.ts`, `tests/save-v3.test.ts`, `tests/save-v4.test.ts`); trafik ataması
   durumun saf işlevidir (`tests/traffic.test.ts`). Hızlandırma yapılırsa sonuç bit düzeyinde aynı
   kalmalı (`tests/determinism.test.ts`).
5. **Zaman yalnızca oyun akarken ilerler:** sabit 10 dakikalık adım, duraklatılmışken hiçbir
   sistem çalışmaz, kare süresi sınırlıdır (arka plandan dönüşte sıçrama yok).
6. **Kayıt uyumluluğu:** kayıt biçimi sürüm 4; sürüm 1, 2 ve 3 kayıtları açılmaya devam eder
   (`tests/save-v3.test.ts`, `tests/save-phase4.test.ts`). Biçim değişirse sürüm artar, eski
   sürümler için güvenli varsayılan yazılır ve test eklenir (`docs/SAVE_FORMAT.md` → "Biçimi
   değiştirirken"). Yeniden hesaplanabilen geçici veri (yol ve ray grafiği, rota önbelleği, erişim
   tabloları, hat ve uçuş çözümleri, günün tarifesi, görsel araçlar, trenler ve uçaklar) kayda
   yazılmaz.
7. **Arayüz Türkçe.** İngilizce küçük üst etiketler bilinçli bir süs ve `lang="en"` taşır.
   Sayıya gelen ekler elle yazılmaz: `withSuffix` (`src/game/core/turkish.ts`).
8. Aşama dışı özellikler (tren sinyalizasyonu, taksi filosu, trafik ışıkları, yük ve lojistik,
   hava durumu, afet, görev, çok oyunculu, geri al) yarım hâlde eklenmez; `docs/ROADMAP.md` ve
   `docs/TODO.md`'de durur. Kataloğu tanımlı ama kapalı ulaşım biçimleri (`MODES`; bugün yalnızca
   deniz otobüsü) kapalı kalır; açmak `docs/TRANSPORT_SYSTEM.md` → "Yeni bir ulaşım türü eklemek"
   adımlarıyla olur.

## Komutlar

```bash
npm run dev        # http://localhost:5173 (?test adresi uçtan uca test kancasını kurar)
npm run check      # tsc -b + eslint + vitest (commit öncesi zorunlu)
npm run build      # tip denetimi + üretim derlemesi
npm run test:e2e   # önce npm run build; duman, yaşayan şehir, ulaşım, raylı sistemler, hat düzenleyicisi, yerleşim
npm run bench      # isteğe bağlı: saat başı simülasyon adımının süresi
```

Uçtan uca testler `vite preview`'u 4173 bağlantı noktasında açar; aynı anda yalnızca bir
önizleme sunucusu çalıştır. Kök depoda `npm run check` ADA'yı denetlemez.

## Kod düzeni

```
src/game/            saf oyun mantığı (DOM yok, Node'da test edilir)
  catalog/           yapı kataloğu: tek kaynak (yeni yapı = bir tanım + model)
  sim/               şehir simülasyonu: Simulation (saat/gün adımı) + sistemler + balance.ts
  transport/         yol ve ray grafiği, rota motoru, ortak erişilebilirlik API'si, hatlar, deniz yolu,
                     istasyonlar, havalimanları ve uçuş hatları
  economy/ rules/ world/ save/ core/
src/engine/          three.js çizimi (oyun durumunu yalnızca okur)
src/session/         oyun ↔ motor ↔ arayüz; araçlar; testHook.ts (yalnızca ?test)
src/ui/ src/store/   React arayüzü, Zustand durum deposu
tests/  e2e/  docs/
```

- Denge sayıları dağıtılmaz: simülasyon `src/game/sim/balance.ts`, inşaat bedelleri
  `src/game/economy/balance.ts`, yapı değerleri `src/game/catalog/buildings.ts`, yol, köprü,
  ulaşım biçimi ve hat araçları `src/game/catalog/transport.ts`, ray türleri ve raylı araçlar
  `src/game/catalog/rail.ts`, uçaklar ve harita dışı varışlar `src/game/catalog/air.ts`.
- Yolculuk süreleri yalnızca yol grafiği ve rota motorundan gelir (`src/game/transport/`,
  `CostModel`); kuş uçuşu uzaklık süre yerine kullanılmaz. Hizmet ve durak erişimi
  `accessibility.ts`'i, iş eşleştirmesi ve trafik ataması `TransportNetwork`'ün önbellekli
  ağaçlarını kullanır.
- Yeni sistem: `src/game/sim/` altında bir sınıf, `Simulation` saat/gün adımına bağlanır,
  arayüze `publish()` özeti ve tipli olaylarla (`events.ts`) ulaşır; kayda giren durumu
  `serialize.ts`'e eklenir. `docs/GAME_SYSTEMS.md` güncellenir.
- Arayüz metinlerinde ve belgelerde yalnızca kodda gerçekten olanı yaz; bir iddiayı yazmadan
  önce koddan doğrula.
