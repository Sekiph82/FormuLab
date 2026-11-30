# FormuLab — POVU 590 yetenek ve ERP entegrasyon denetimi: yönetici özeti

Tarih: 2026-11-30. Yalnızca denetimdir: uygulama kodu, `TASKS.md` ve sahip verisi değiştirilmedi.
Denetlenen commit'ler: FormuLab `dbe64bb`, fmcg-erp-system `9fd3abd`, PackLab `f8cf9ae1`.

## Sonuç

FormuLab, formülasyon, kimyasal araştırma, laboratuvar ve regülasyon kanıtı için güçlü bir uzman masaüstü uygulamasıdır. ERP ile hiçbir entegrasyonu yoktur. İki sistem ortak veritabanı veya API paylaşmıyor. Entegrasyon, FormuLab'ın çevrimdışı çalışmasını bozmadan önce dosya tabanlı yapılabilir.

## Kesin durum sayıları (590 kimliğin her biri bir kez)

| Durum | Sayı |
|---|---|
| IMPLEMENTED_VERIFIED | 19 |
| IMPLEMENTED_UNVERIFIED | 3 |
| PARTIAL | 25 |
| PLANNED_ONLY | 0 |
| MISSING | 2 |
| EXTERNAL_ONLY | 17 |
| NOT_APPLICABLE | 524 |
| UNKNOWN | 0 |
| **Toplam** | **590** |

## Kapsama

- **590'lık kurumsal envanterin FormuLab tarafından karşılanması:** %3,7 tam uygulanmış (22/590). PARTIAL yarım sayılırsa %5,8. Herhangi bir kod varsa %8,0. FormuLab uzman bir uygulama olduğu ve 524 kimlik kapsam dışı olduğu için bu düşük oran beklenen bir sonuçtur.
- **FormuLab'ın kendi uzman kapsamındaki uygulama oranı** (payda 44 kimlik, 590 değil): %50,0 tam uygulanmış (22/44). PARTIAL yarım sayılırsa %72,7. Ortalama olgunluk 5,5/10.

## Güçlü yönler (kod + bu denetimde koşturulan testler)

- Formül oluşturucu, değiştirilemez sürüm kontrolü ve maliyet/optimizasyon motoru (PuLP).
- İkame, uyumluluk, güvenlik taraması, stabilite, DOE, laboratuvar denemeleri ve test tanımları.
- Kenya/EAC regülasyon kuralları, dosyalar (dossier), iddialar (claim), etiket tutarlılığı ve tedarikçi SDS çıkarımı.
- Açık erişim literatür hattı.
- `pilot_approved` ve `production_approved` durumlarını yalnızca isimli bir insan verebilir. Kural hem paylaşılan şemada hem Rust'ta zorunlu.
- Testler: paylaşılan paket 2.731 test geçti; Python çalışma zamanı 490 geçti, 17 atlandı; masaüstü arayüz testleri: 205 dosyada 1.971 test geçti.

## Önemli bulgular

- **Elsevier/ScienceDirect erişimi yok.** Kodda veya yapılandırmada hiçbir lisanslı tam metin entegrasyonu bulunmuyor. Literatür hattı yalnızca açık erişimli metinlerle çalışıyor; lisanslı makaleler ancak elle PDF olarak eklenebilir.
- **Eksikler:**
  - GHS karışım sınıflandırması;
  - bitmiş ürün SDS'i üretimi;
  - koku alerjeni/IFRA kuralları;
  - patent araştırması (yalnızca Europe PMC kayıtları var);
  - genel numune kaydı;
  - düzenlenmiş ELN;
  - mühendislik ölçeklendirmesi;
  - e-imza ve MFA.
- **Gereksiz tekrar:** FormuLab'da tedarikçi, satın alma fiyatı, stok, döviz kuru, fabrika maliyet profili, ambalaj BOM'u ve çizim (artwork) kayıtları var; bunlar ERP'ye ait olmalı. Sahip verisinde hepsi boş, bu yüzden geliştirmeyi şimdi durdurmanın maliyeti yok.
- **ERP tarafında çakışma:** ERP'de bağımsız bir yapay zekâ formül üreticisi var. Materyal ve BOM ile bağlantısı yok, sahte veri sabitine dayanıyor ve "onayla" uç noktası taşıyor. Bu üretici kaldırılmalı ya da salt-okunur hale getirilmeli.
- **PackLab:** FormuLab ile doğrudan bağlantı önerilmiyor. Ambalaj verisi PackLab → ERP → FormuLab yoluyla gelmeli; FormuLab yalnızca referans tutmalı.

## Entegrasyon hazırlığı: DÜŞÜK

Yapı taşları her iki tarafta mevcut:
- FormuLab'da dosya, veritabanı ve REST bağlayıcıları, kimlik eşleme (crosswalk) ve 45 veri şablonu;
- ERP'de CSV toplu içe aktarma, data-sync, idempotency anahtarları.

Eksikler:
- ERP'de ana veri için makineden makineye yetkilendirme yok: API anahtarları zorunlu tutulmuyor; PAT kapsamları yalnızca CRM/MCP için.
- Ortak kimlikler yok; FormuLab sürüm kimliği ERP'de tutulamıyor.
- ERP'de BOM/spesifikasyon içe aktarma adaptörü yok.
- Fabrika çalışmadığı için gerçek veri yok.

**Kural:** Yapay zekâ tarafından üretilmiş, taslak veya onaysız formül hiçbir zaman otomatik olarak üretim reçetesi olmayacak. Yalnızca insan onaylı `production_approved` sürümler dışa aktarılır. ERP bunları TASLAK olarak alır ve kendi onay sürecinden geçirir.

## Engeller

- **Fiziksel:** fabrika, ekipman, pilot parti, laboratuvar ve stabilite sonuçları henüz yok.
- **Regülasyon:** ücretli KEBS/EAS ve IFRA standartları; isimli regülasyon sorumlusu.
- **Harici:** lisanslı literatür yetkisi yok; tedarikçi portallarında giriş ve MFA kullanıcı tarafından yapılmalı.
- **Sahip kararları:**
  - yasal e-imza ERP'de mi olacak?
  - üretim sürümünü kim onaylayacak?
  - materyal alanlarının sahipliği nasıl bölünecek?
- **Bu denetimde yapılamayanlar:** Rust testleri (disk alanı) ve yerel uygulamada giriş sonrası arayüz kontrolü (şifre girilmez).

## Önerilen sonraki adımlar

1. Sahip onayı: önerilen iş listesi (`FORMULAB_PROPOSED_BACKLOG.md`) ve yukarıdaki üç karar.
2. FormuLab: `formulab.erp.v1` ve `formulab.release.v1` değişim şemaları ile sözleşme testleri (INT-01, INT-04, INT-05).
3. FormuLab: tekrar eden ana veri koleksiyonlarını genişletmeyi durdurmak; ERP verisi gelince salt-okunur ayna moduna geçmek (INT-03).
4. ERP (ayrı depo): kapsamlı makine jetonu, BOM/spesifikasyon içe aktarma, malzeme bazında güncel fiyat görünümü; yapay zekâ formül üreticisinin kaldırılması.
5. Uzman boşluklar: önce GHS karışım sınıflandırması ve SDS taslağı (GAP-01, GAP-02), sonra IFRA kuralları ve patent araştırması.
