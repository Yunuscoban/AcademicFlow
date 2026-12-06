# AcademicFlow

AcademicFlow, BMB315 Web Programlama dersi için geliştirilen bir tez ve proje danışmanlık takip sistemidir. Öğrenciler danışman seçip tez ve bitirme projelerini yönetir, görüşme talep eder ve geri bildirimlerini takip eder. Danışmanlar kendilerine yönlendirilen projeleri değerlendirir, ilerlemeyi günceller ve görüşme sonuçlarını kaydeder.

## Mevcut durum

**Giriş, öğrenci kaydı ve rol panelleri hazır.** Başlangıç ekranı API ve MySQL durumunu `/api/health` üzerinden gösterir. Öğrenciler kayıt ekranından hesap oluşturabilir. Öğrenciler ve danışmanlar aynı giriş ekranından kendi panellerine geçer. Proje ve görüşme yönetimi sonraki aşamalardadır. Teknik tasarım ve kabul kriterleri [PROJECT_PLAN.md](PROJECT_PLAN.md) dosyasında yer alıyor.

## Teknolojiler

| Katman | Teknolojiler |
|---|---|
| Ön yüz | React, React Router, React Context, Vite, Tailwind CSS |
| API | Node.js 26 LTS, Express, Helmet, JWT, bcrypt |
| Veri | MySQL 8.4 LTS, Sequelize, Sequelize CLI migration dosyaları |
| Çalıştırma ve test | Docker Compose, GitHub Actions, Jest, Supertest, Node.js test çalıştırıcısı, Playwright Core |

## Docker Compose ile çalıştırma

Docker Desktop açıkken, proje kökünde ilk kez kurulum yapıyorsan `.env.example` dosyasını `.env` olarak kopyala. `DB_PASSWORD` ve `DB_ROOT_PASSWORD` için farklı yerel parolalar belirle. `JWT_SECRET` için kriptografik olarak rastgele en az 32 baytlık bir anahtar kullan. 32 rastgele baytı 64 onaltılık karakter olarak saklayabilirsin. Mevcut kurulumda `.env` dosyasına yalnız eksik anahtarı ekle ve MySQL değerlerini koru. Yerel `.env` Git tarafından yok sayılır.

```powershell
if (-not (Test-Path -LiteralPath .env)) {
  Copy-Item -LiteralPath .env.example -Destination .env
}
```

`.env` dosyasını kaydettikten sonra çalıştır.

```powershell
docker compose up --build
```

Tarayıcıdan **http://127.0.0.1:8080** adresini aç. `APP_PORT` değiştirilirse adresi buna göre güncelle. MySQL yalnız Compose ağı üzerinden erişilebilir. Başlangıçta DB sağlık kontrolü geçer, bekleyen migration'lar uygulanır ve HTTP sunucusu açılır. MySQL verisi `mysql_data` adlı Compose volume'unda saklanır.

Başka bir terminalde durum ve migration kaydını kontrol edebilirsin.

```powershell
docker compose ps
docker compose exec app npm run db:migrate:status
curl.exe -i http://127.0.0.1:8080/api/health
```

MySQL bağlantısı kullanılabiliyorsa uç HTTP 200, bağlantı kurulamazsa HTTP 503 döndürür. `docker compose stop` servisleri durdurur ve veriyi korur.

## Yerel geliştirme ve test

Yerel komutlar Node.js 26 LTS gerektirir. PowerShell'de `npm.cmd` kullan. Compose çalışırken Vite ön yüzü için ikinci bir terminalde aşağıdaki komutları çalıştır. Vite, `/api` isteklerini `.env` dosyasındaki `APP_PORT` üzerinden Express'e iletir.

```powershell
npm.cmd ci --prefix frontend --cache .npm
npm.cmd run dev --prefix frontend
```

Vite adresi **http://127.0.0.1:5173**. Ön yüz derlemesi ve başlangıç API testleri proje kökünden çalışır.

```powershell
npm.cmd run build --prefix frontend
npm.cmd test --prefix frontend
npm.cmd ci --prefix backend --cache .npm
npm.cmd test --prefix backend
```

Jest ve Supertest, sağlık ucu ile kimlik doğrulama ve yetkilendirme akışlarını doğrular. Gerçek MySQL ve Compose API kontrolü için Docker Desktop açıkken çalıştır.

```powershell
npm.cmd run test:mysql --prefix backend
```

Bu komut rastgele adlandırılmış ayrı bir Compose projesi ve `academicflow_auth_test` şeması kullanır. Öğrenci kaydını, eşzamanlı e-posta tekrarını, danışman komutunu ve her iki rolün girişini sınar. Çıkışta yalnız oluşturduğu test projesini ve test volume'unu temizler.

Chrome ve Docker Desktop kuruluysa, üretim arayüzünü tarayıcıda gerçek API ile sınamak için çalıştır.

```powershell
npm.cmd run test:browser --prefix frontend
```

Tarayıcı testi ayrı bir Compose projesi, `academicflow_browser_test` şeması ve ayrı Chrome profili kullanır. Öğrenci kaydını, iki rolle girişi, rol sınırlarını ve responsive düzeni sınar. Ayrıca yerel form gönderiminin POST kaldığını, `AbortSignal.any()` devre dışıyken oturumun çalıştığını, bağlantı geri geldiğinde tek kontrol yapıldığını ve geciken yanıtların çıkışı veya gezinmeyi geçersiz kılmadığını doğrular. Test ortamı kapanırken kendi volume'u ve Chrome profili temizlenir.

## Sürekli entegrasyon

[CI iş akışı](.github/workflows/ci.yml), `main` dalına yapılan push işlemlerinde ve bu dalı hedefleyen pull request'lerde tetiklenir. Ubuntu 24.04 üzerinde Node.js 26.x ve beraberindeki npm ile iki iş çalıştırır.

- **Otomatik testler ve üretim derlemesi.** Her iki paketi kendi kilit dosyasından `npm ci` ile kurar, backend ve frontend testlerini çalıştırır, Vite üretim çıktısını derler. npm indirme önbelleği iki kilit dosyasına göre belirlenir.
- **Docker Compose ve MySQL entegrasyonu.** Mevcut `npm run test:mysql --prefix backend` komutu uygulama imajını derler, iki servisin sağlıklı olmasını bekler ve gerçek MySQL üzerinde kimlik API'sini sınar. Test kendi Compose projesi, volume'u ve rastgele üretilen kimlik bilgileriyle çalışır. Compose'un yerel `.env` yüklemesi kapalıdır.

CI sonucunun başarılı olması için iki işin de geçmesi gerekir. Aynı Git ref'i için yeni bir çalışma tetiklendiğinde önceki çalışma iptal edilir. Sonuçlar ilk GitHub çalıştırmasından sonra deponun **Actions** sekmesinden izlenebilir. Chrome testi yukarıdaki yerel komutla çalıştırılır.

## Ekranlar

| Rota | Kullanım |
|---|---|
| `/` | AcademicFlow başlangıç ekranı ve API/MySQL sağlık kontrolü. |
| `/login` | Öğrenci ve danışman için ortak giriş. |
| `/register` | Öğrenci kaydı. Kayıt tamamlandığında giriş ekranı açılır. |
| `/dashboard` | Oturumdaki role göre ilgili panele yönlendirir. |
| `/dashboard/student`, `/dashboard/advisor` | Korumalı öğrenci ve danışman panelleri. Hesap bilgileri, çıkış ve geliştirme aşamasındaki iş akışları için boş durum. |

React Context başlangıçta ve girişten sonra `GET /api/auth/me` ile oturumu doğrular. Açık panel, pencere tekrar odaklandığında veya görünürken 60 saniyede bir yeniden doğrulanır. Geçici ağ veya sunucu hatasında bağlantı geri geldiğinde tek bir kontrol yapılır. Yanıt `401` ise geçerli bir oturum bulunmadığı gösterilir. `403` ayrı ele alınır. Çıkış, bekleyen oturum kontrolünü iptal eder ve başarı bildirimi yalnız API `204` yanıtı verdiğinde gösterilir. Tarayıcı yerel depolamasına parola veya token yazılmaz.

## Kimlik doğrulama API'si

| Metot ve yol | Kullanım | Başarı |
|---|---|---|
| `POST /api/auth/register` | JSON gövdesi `fullName`, `email` ve `password` alanlarını alır. Öğrenci hesabı açar. | 201 |
| `POST /api/auth/login` | JSON gövdesi `email` ve `password` alanlarını alır. Oturum çerezini ayarlar. | 200 |
| `GET /api/auth/me` | Oturum çerezini alır ve kullanıcının güncel kimliğini ve rolünü döndürür. | 200 |
| `POST /api/auth/logout` | Oturum çerezini siler. Tekrarlanabilir. | 204 |

Yeni öğrenci ve danışman parolaları en az 12 karakter ve en fazla 72 UTF-8 baytı olmalıdır. Örneğin “a” bir, “ş” iki bayt sayılır. Yeni parolalarda satır sonu karakterleri (CR veya LF) reddedilir. Bu kural hesap oluşturmada uygulanır. Tarayıcı çerezi `HttpOnly`, `SameSite=Lax` ve HTTPS modunda `Secure` olarak alır. JWT yaklaşık 30 dakika geçerlidir. Çıkış tarayıcıdaki çerezi kaldırır. Daha önce kopyalanmış bir token süresi dolana kadar geçerli kalır.

Üç POST isteğinde izin verilen adresi belirten `Origin` başlığı gerekir. Eksik, `null` veya eşleşmeyen Origin **403** alır. Varsayılan adresler `http://127.0.0.1:8080` (veya yapılandırılmış `APP_PORT`) ve `http://127.0.0.1:5173` olur. `APP_ORIGINS`, bu varsayılanları virgülle ayrılmış tam adreslerle değiştirebilir. Yerel HTTP modu loopback adresleri kabul eder. HTTPS dağıtımında `LOCAL_HTTP=false` ve açıkça tanımlanmış HTTPS kaynakları kullanılır.

Hız sınırları tek sunucu sürecinde tutulur. Kayıt IP başına saatte 10 isteğe, başarısız giriş 15 dakikada IP başına 30 ve IP ile e-posta birleşimi başına 5 denemeye izin verir. Sınır aşıldığında **429** ve `Retry-After` döner. Express istemci IP'si için proxy başlıklarına güvenmez.

### Danışman hesabı

Compose çalışırken yerel erişimi olan operatör aşağıdaki komutu etkileşimli terminalde çalıştırır. Komut adı, e-postayı ve ekranda gösterilmeyen parolayı sorar.

```powershell
docker compose exec app npm run advisor:create
```

| Rol | Örnek e-posta | Hesap oluşturma |
|---|---|---|
| Öğrenci | `ogrenci@example.test` | `/register` ekranı |
| Danışman | `danisman@example.test` | Operatör komutu |

Bu adresler örnektir. Parolalar hesap oluşturulurken yerel olarak belirlenir. Teslim için çalışan uygulamadan alınmış 3–5 ekran görüntüsü burada yayımlanacak.

## Yapay zekâ kullanımı

OpenAI Codex, proje ortamının incelenmesinde, teknik plan, uygulama temeli, backend ve frontend kimlik doğrulaması, Docker, test ve CI çalışmalarında kullanıldı. Giriş ve kayıt ekranındaki kütüphane görseli OpenAI ImageGen ile üretildi. Uygulama geliştikçe katkılar ve doğrulamalar bu bölümde güncellenecek.
