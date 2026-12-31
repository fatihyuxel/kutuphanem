# Kütüphanem

Kişisel, çevrimdışı çalışan etkileşimli kitaplığın. Okuduğun kitapları sıcak raflara diz. Akşam ışıklarını yak. Pikaptan yağmur sesi aç. Kitaplarını barkodla ekle.

**Canlı uygulama:** [fatihyuxel.github.io/kutuphanem](https://fatihyuxel.github.io/kutuphanem/)

![Kütüphanem önizleme](public/og-preview.png)

## Ekran görüntüleri

| Akşam modu | Kitap kartı ve özet |
| --- | --- |
| <img src="docs/screenshot-evening.png" alt="Kütüphanem akşam görünümü: ışıklı raflar, mum, kitaplar ve süsler" width="280" /> | <img src="docs/screenshot-pullout.png" alt="Kütüphanem kitap kartı: İnce Memed 1 kapağı ve özeti" width="280" /> |

## Özellikler

- **3B kitaplık:** Sırtlar, dört raflı kitaplıklar ve sürükle-bırak ile sıralama.
- **Akşam ışığı:** Peri ışıkları, yanan mumlar, fener ve sıcak lamba tonları.
- **Yağmur sesi:** Pikap düğmesiyle açılan, cihazda üretilen çevrimdışı ses.
- **Kitap ekleme:** Open Library araması, ISBN girişi, barkod tarama ve elle ekleme.
- **Gerçek kapaklar:** Open Library’den kapak indirme ve sırta renk uyarlama.
- **Okuma günlüğü:** Durum, puan, alıntı, not, özet ve yıllık hedef.
- **İstatistikler:** Aylık okuma, yazarlar, türler ve yıllık hedef ilerlemesi.
- **Yedekleme:** Tek JSON dosyasıyla yedek indir ve geri yükle.
- **PWA:** Çevrimdışı çalışma, ana ekrana ekleme ve tek dokunuşla kurulum.

## Gizlilik

**Hesap yok, sunucu yok, veriler yalnız cihazında.**

Kitapların, notların, alıntıların, kapakların ve ayarların tarayıcının IndexedDB deposunda kalır. Uygulama analitik izleme veya kullanıcı hesabı kullanmaz.

Ağ yalnız iki istek için kullanılır:

- Kitap aradığında veya kapak indirdiğinde Open Library’ye istek gider.
- Yazı tipleri Google Fonts’tan yüklenir.

## Telefona kurulum

### Android (Chrome)

1. [fatihyuxel.github.io/kutuphanem](https://fatihyuxel.github.io/kutuphanem/) adresini Chrome’da aç.
2. Üst çubuktaki **Kur** düğmesine dokun.
3. Düğme görünmezse Chrome menüsünden **Uygulamayı yükle** veya **Ana ekrana ekle** seçeneğini kullan.
4. Kurulumu onayla. Kütüphanem tam ekran açılır.

### iPhone ve iPad (Safari)

1. Adresi Safari’de aç.
2. Paylaş düğmesine dokun.
3. **Ana Ekrana Ekle** seçeneğini seç.
4. **Ekle** düğmesine dokun.

Not: iOS tarayıcı kurulum istemi göstermez. Safari paylaşım menüsü kullanılır.

## Yerel geliştirme

Gereken araçlar: Node.js 20 veya üzeri ve npm.

```sh
npm install
npm run dev
```

Geliştirme sunucusu uygulamayı `/kutuphanem/` alt yolunda açar.

| Komut | Görev |
| --- | --- |
| `npm run dev` | Geliştirme sunucusunu başlatır. |
| `npm run build` | Üretim derlemesini `dist/` klasörüne yazar. |
| `npm run preview` | Üretim derlemesini yerelde sunar. |
| `npm run typecheck` | TypeScript denetimi yapar. |
| `npm test` | Vitest testlerini çalıştırır. |
| `npm run smoke` | Başsız Chrome ile üretim derlemesini sınar. |
| `npm run secret-check` | Sır ve kişisel bilgi taraması yapar. |
| `npm run deploy` | Derlemeyi GitHub Pages `gh-pages` dalına yayınlar. |

Varsayılan alt yol `/kutuphanem/` değeridir. `VITE_BASE_PATH` ortam değişkeni derleme taban yolunu değiştirir. Manifest yolları `/kutuphanem/` için sabittir.

Ekran görüntülerini ve OG kartını yenilemek için:

```sh
npm run build
node scripts/capture-preview.mjs
npm run build
```

## Güvenlik ve yayınlama

- **Sır taraması:** `npm run secret-check` tüm proje dosyalarını tarar. API anahtarları, özel anahtar başlıkları, kişisel e-postalar, ev dizini yolları ve özel ağ adresleri arar. Eşleşen değeri hiçbir zaman yazdırmaz. Yalnız `dosya:satır — kural` satırını gösterir.
- **Commit kancası:** `.githooks/pre-commit` sahnelenen dosyaları ve yazar e-postasını denetler. `npm install` sonrası `prepare` betiği kancayı etkinleştirir.
- **Yazar e-postası:** GitHub noreply adresi kullan. Kişisel e-posta alan adları commit kancasında reddedilir.
- **Yayınlama:** `npm run deploy` sırasıyla sır taraması, tip denetimi, testler, derleme ve `gh-pages` aktarımını çalıştırır. Aktarım geçici bir depoda tek commit oluşturur. `main` çalışma ağacına dokunmaz.
- **GitHub Pages ayarı:** Depo ayarlarında Pages kaynağını `gh-pages` dalı ve `/ (root)` klasörü olarak seç.
- **Yerel ölçümler:** `scripts/secret-check.mjs` ve `scripts/deploy-gh-pages.mjs` harici bağımlılık kullanmaz.

## Teknolojiler

React 19, TypeScript, Vite 8, Tailwind CSS 4, Dexie, Motion, vite-plugin-pwa, lucide-react ve Vitest.

## Lisans

MIT Lisansı. Ayrıntılar için [LICENSE](LICENSE) dosyasına bak.
