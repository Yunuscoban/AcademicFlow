# AcademicFlow

AcademicFlow, BMB315 Web Programlama dersi için geliştirilen bir tez ve proje danışmanlık takip sistemidir. Öğrenciler danışman seçip tez ve bitirme projelerini yönetir, görüşme talep eder ve geri bildirimlerini takip eder. Danışmanlar kendilerine yönlendirilen projeleri değerlendirir, ilerlemeyi günceller ve görüşme sonuçlarını kaydeder.

- **Öğrenci:** Yunus Çoban (1240606047)
- **Konu:** Tez ve Proje Danışmanlık Takibi
- **Atanan ek özellik:** Docker Compose ile uygulama ve veritabanının tek komutla çalıştırılması.

[Kurulum](#docker-compose-ile-çalıştırma) · [Örnek hesaplar](#danışman-hesabı) · [Ekran görüntüleri](#ekran-görüntüleri) · [Veritabanı](#veritabanı-mimarisi) · [API özeti](#api-özeti) · [Testler](#yerel-geliştirme-ve-test) · [Sınırlamalar](#bilinen-sınırlamalar-ve-sonraki-geliştirmeler)

## Mevcut durum

Meridyen görsel sistemi karşılama, giriş, öğrenci kaydı ve rol bazlı çalışma alanlarında kullanılır. Öğrenciler başvurularını, görüşmelerini ve danışman notlarını takip eder. Danışmanlar karar kuyruğunu, öğrencilerini ve proje ilerlemesini yönetir. API ve MySQL sağlığı işletim için `/api/health` üzerinden kontrol edilir. Teknik tasarım ve kabul kriterleri [PROJECT_PLAN.md](PROJECT_PLAN.md) dosyasında yer alıyor.

- Öğrenci kaydı, kontrollü danışman hesabı oluşturma ve rol bazlı erişim.
- Proje başvurusu, düzenleme, silme, danışman kararı, yeniden gönderim ve ilerleme takibi.
- Projelerde başlık araması, tür ve durum filtreleri ve sunucu taraflı sayfalama.
- İstanbul saatine göre görüşme ajandası, çakışma denetimi ve görüşme sonuçları.
- Geri bildirim günlüğü, gerçek veriye dayalı rol panelleri ve uygulama içi bildirimler.

## Teknolojiler

| Katman | Teknolojiler |
|---|---|
| Ön yüz | React, React Router, React Context, Vite, Tailwind CSS |
| API | Node.js 26 LTS, Express, Helmet, JWT, bcrypt |
| Veri | MySQL 8.4 LTS, Sequelize, Sequelize CLI migration dosyaları |
| Çalıştırma ve test | Docker Compose, GitHub Actions, Jest, Supertest, Node.js test çalıştırıcısı, Playwright Core |

## Docker Compose ile çalıştırma

**Gerekenler:** Docker Desktop (Docker Engine ve Compose eklentisi), modern bir tarayıcı ve PowerShell. Kaynak kodu yerelde derlemek veya otomatik testleri çalıştırmak için ayrıca Node.js 26.x ve npm gerekir. ZIP'ten çıkarılan proje kökünde terminal açın. Docker Desktop'ı başlatın.

İlk kurulumda aşağıdaki PowerShell bloğu `.env.example` dosyasından yerel yapılandırmayı üretir. İki ayrı veritabanı parolası ve bağımsız JWT imzalama anahtarı rastgele oluşturulur. Mevcut `.env` dosyası korunur.

```powershell
if (-not (Test-Path -LiteralPath .env)) {
  function New-LocalSecret {
    $bytes = New-Object byte[] 32
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    [BitConverter]::ToString($bytes).Replace('-', '').ToLowerInvariant()
  }
  $config = Get-Content -LiteralPath .env.example -Raw
  $config = $config -replace '(?m)^DB_PASSWORD=[^\r\n]*', ('DB_PASSWORD=' + (New-LocalSecret))
  $config = $config -replace '(?m)^DB_ROOT_PASSWORD=[^\r\n]*', ('DB_ROOT_PASSWORD=' + (New-LocalSecret))
  $config = $config -replace '(?m)^JWT_SECRET=[^\r\n]*', ('JWT_SECRET=' + (New-LocalSecret))
  [IO.File]::WriteAllText((Join-Path (Get-Location).Path '.env'), $config, [Text.UTF8Encoding]::new($false))
}
```

| Ortam değişkeni | Yerel kurulum |
|---|---|
| `APP_PORT` | `8080`. Kullanılabilir bir port seçilebilir. |
| `DB_NAME`, `DB_USER` | `academicflow`, `academicflow` |
| `DB_PASSWORD`, `DB_ROOT_PASSWORD` | Kurulumda üretilen iki ayrı parola |
| `JWT_SECRET` | Bağımsız, rastgele 32 baytlık anahtarın hex gösterimi |
| `LOCAL_HTTP` | `true`, yalnız yerel loopback HTTP kullanımı |
| `APP_ORIGINS` | Boş bırakılırsa yapılandırılan loopback adresleri |

`.env` Git dışında tutulur. Kurulumdan sonra uygulamayı ve MySQL'i birlikte başlatmak için çalıştırın.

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

### Danışman hesabı

Temiz kurulum boş bir veritabanıyla başlar. Öğrenci kaydı arayüzden yapılır. Danışman hesabını oluşturmak için Compose çalışırken ikinci bir etkileşimli terminalde aşağıdaki komutu çalıştırın.

```powershell
docker compose exec app npm run advisor:create
```

Komut ad, e-posta ve ekranda gösterilmeyen parolayı sorar. Her iki hesap için en az 12 karakterli, yerel olarak belirlediğiniz farklı parolalar kullanın. Aşağıdaki bilgiler örnektir. Hesapları ilk kurulumda oluşturmanız gerekir.

| Rol | Örnek ad | Örnek e-posta | Hesap oluşturma |
|---|---|---|---|
| Danışman | Dr. Örnek Danışman | `danisman@example.test` | Operatör komutu |
| Öğrenci | Örnek Öğrenci | `ogrenci@example.test` | [Öğrenci kaydı](http://127.0.0.1:8080/register) |

1. Danışman hesabını operatör komutuyla oluşturun.
2. Öğrenci hesabını kayıt ekranından oluşturun ve [giriş ekranından](http://127.0.0.1:8080/login) giriş yapın.
3. Yeni proje oluşturup danışman olarak örnek danışmanı seçin.
4. Çıkış yapın, danışman hesabıyla giriş yapın, başvuruyu onaylayın ve ilerlemeyi güncelleyin.
5. Öğrenci görüşme isteyebilir. Danışman isteği değerlendirir ve etkin proje için geri bildirim oluşturabilir.

## Ekran görüntüleri

Güncel Meridyen arayüzü, temiz ve izole MySQL kurulumunda sentetik akademik kayıtlarla gerçek Chrome üzerinden görüntülendi.

### Giriş

![AcademicFlow giriş ekranı](docs/screenshots/01-login.jpg)

### Öğrenci genel bakış

![Öğrencinin proje ilerlemesi, görüşmeleri ve geri bildirimleri](docs/screenshots/02-student-dashboard.jpg)

### Proje listesi

![Arama, filtreleme ve sayfalama içeren proje listesi](docs/screenshots/03-project-list.jpg)

### Proje oluşturma

![Öğrenci proje başvuru formu](docs/screenshots/04-project-form.jpg)

### Danışman proje detayı

![Danışmanın proje detayında ilerleme ve durum işlemleri](docs/screenshots/05-project-detail.jpg)

## Veritabanı mimarisi

MySQL 8.4 üzerinde Sequelize kullanılır. Uygulama şeması on sürümlü migration ile kurulur. Altı uygulama tablosu ve migration geçmişini tutan `SequelizeMeta` tablosu vardır.

```mermaid
erDiagram
    USERS ||--o{ PROJECTS : student
    USERS ||--o{ PROJECTS : advisor
    USERS ||--o{ PROJECT_SUBMISSIONS : submits
    PROJECTS ||--o{ MEETINGS : includes
    PROJECTS ||--o{ FEEDBACK : receives
    USERS ||--o{ FEEDBACK : writes
    USERS ||--o{ NOTIFICATIONS : receives
    PROJECTS o|--o{ NOTIFICATIONS : target
    MEETINGS o|--o{ NOTIFICATIONS : target
    FEEDBACK o|--o{ NOTIFICATIONS : target
```

| Tablo | Sorumluluk |
|---|---|
| `users` | Öğrenci ve danışman hesapları, benzersiz e-posta, bcrypt parola hash'i |
| `projects` | Öğrenci ve danışman ilişkileri, başvuru durumu, revizyon ve ilerleme |
| `project_submissions` | Öğrenciye bağlı başvuru anahtarı, istek özeti ve oluşturulan proje kimliği |
| `meetings` | Projeye bağlı görüşme zamanı, durumu, gerekçeler ve sonuç |
| `feedback` | Projeye ve atanmış danışmana bağlı geri bildirim geçmişi |
| `notifications` | Alıcıya bağlı olay, ilgili kayıt referansları ve okunma zamanı |

Yabancı anahtarlar, benzersiz indeksler ve CHECK kısıtları veri bütünlüğünü korur. Proje başvuru anahtarı, silinen projeden sonra da geçmişi koruyacak şekilde proje kimliğini saklar. Transaction'lar durum geçişlerini, görüşme çakışmalarını ve bildirim yazımını birlikte denetler. Tarihler UTC saklanır ve İstanbul saatinde gösterilir. Alanlar ve kısıtlar [proje planındaki veri modelinde](PROJECT_PLAN.md#3-veri-modeli-ve-erd) açıklanır.

## API özeti

Express üzerinde 23 REST işlemi bulunur. Aşağıdaki grupların ayrıntılı istek ve yanıt sözleşmeleri README'nin sonraki bölümlerindedir.

| Grup | Metot ve yol | İşlem sayısı |
|---|---|---:|
| Sağlık | GET `/api/health` | 1 |
| Oturum | POST `/api/auth/register`, POST `/api/auth/login`, GET `/api/auth/me`, POST `/api/auth/logout` | 4 |
| Genel bakış | GET `/api/dashboard` | 1 |
| Dizin | GET `/api/advisors`, GET `/api/students` | 2 |
| Projeler | GET/POST `/api/projects`, GET/PATCH/DELETE `/api/projects/:projectId`, PATCH `/api/projects/:projectId/tracking` | 6 |
| Görüşmeler | GET `/api/meetings`, POST `/api/projects/:projectId/meetings`, PATCH `/api/meetings/:meetingId/status` | 3 |
| Geri bildirim | GET/POST `/api/projects/:projectId/feedback` | 2 |
| Bildirimler | GET `/api/notifications`, GET `/api/notifications/unread-count`, PATCH `/api/notifications/:notificationId/read`, PATCH `/api/notifications/read-all` | 4 |

JWT imzalı HttpOnly çerez, sunucuda rol ve kaynak sahipliği kontrolü, bcrypt, girdi doğrulaması, Origin denetimi, Helmet, giriş hız sınırı ve ORM/bağlı sorgu değerleri kullanılır. React metinleri güvenli biçimde işler. API 200, 201, 204 başarı kodları ve 400, 401, 403, 404, 409, 413, 429 gibi uygun hata kodları döndürür.

## Mevcut veritabanını yükseltme

`20261206000100-create-projects.js` tabloyu kurar. `20261206000200-enforce-project-integrity.js` mevcut tabloya rol ve alan kısıtlarını ekler. `20261207000100-add-project-revision.js`, mevcut ve yeni projelerde başlangıç değeri `1` olan `revision` sütununu ekler. İleri migration'lar kullanıcıları ve geçerli proje kayıtlarını korur.

`20261208000100-create-project-submissions.js`, anahtarlı proje başvuruları için `project_submissions` tablosunu ekler. Daha önceki proje ve kullanıcı kayıtları yerinde kalır. Anahtar geçmişi bulunan tablonun geri alınması engellenir. Bu kontrol, revizyon migration'ında olduğu gibi `LOCK TABLES` yetkisi gerektirir.

`20261208000200-create-meetings.js`, mevcut satırları değiştirmeden `meetings` tablosunu, proje yabancı anahtarını ve zaman aralığı kısıtını ekler. Geri alma yalnızca boş `meetings` tablosunda yapılabilir. Kayıt denetimi ve tablo kaldırma aynı MySQL oturum kilidini kullanır. Görüşme verisi olan kurulumları ileri migration ile güncelle.

`20261210000100-add-meeting-request-key.js`, görüşmelere `NULL` olabilen `request_key` sütunu ve `(project_id, request_key)` benzersiz indeksi ekler. Eski kayıtların anahtarı `NULL` kalır. Kayıtlı bir anahtar varsa geri alma, mevcut görüşmeleri ve tekrar gönderim bilgisini korumak için durur. [MySQL benzersiz indeksler](https://dev.mysql.com/doc/refman/8.4/en/create-index.html)

`20261210000200-create-feedback.js` önce proje ve danışman eşleşmesi için benzersiz indeksi, ardından `feedback` tablosunu ekler. Mevcut proje ve görüşme satırları korunur. Tablo oluştuğu halde `SequelizeMeta` kaydı yazılamadıysa yeniden çalıştırma tablo tanımını, indeksleri ve yabancı anahtarları doğrular. Şema uyumluysa mevcut kayıtlar korunur ve CLI eksik metadata kaydını yazar. Uyumsuzlukta migration durur ve şemanın incelenmesi gerekir. Geri alma aynı MySQL oturumundaki yazma kilidi altında tablonun boşluğunu kontrol eder. Geri bildirim varsa DDL öncesinde durur ve migration kaydı korunur. Veri içeren kurulumları ileri migration ile güncelle.

`20261211000100-add-feedback-request-key.js` geri bildirimlere `NULL` olabilen `request_key` sütunu ve proje kapsamında benzersiz indeks ekler. Mevcut satırlar korunur. Yarım kalan migration, mevcut sütun ve indeks tanımı uyumluysa devam eder. Anahtar saklayan bir kayıt varsa geri alma reddedilir. [MySQL atomik DDL](https://dev.mysql.com/doc/refman/8.4/en/atomic-ddl.html)

`20261213000100-create-notifications.js` bildirim tablosunu ve ilişkilerini tek DDL işlemiyle ekler. Mevcut akademik kayıtlar için geriye dönük bildirim oluşturulmaz. DDL sonrası kesintide CLI, mevcut tablo tanımını doğrulayıp metadata kaydını tamamlar. Şema uyumsuzsa işlem durur. Bildirim bulunan tabloda geri alma reddedilir.

1. Mevcut Compose projesi, `.env` ve `mysql_data` volume'u ile devam et. Başlamadan önce migration durumunu kontrol et ve veritabanı yedeği al. `projects` zaten varsa eski atamaları ve yalnız boşluk karakterlerinden oluşan metinleri denetle. MySQL tabloyu yeniden oluşturabileceği için yükseltmeyi uygulama yazımlarının durduğu bir bakım aralığında yap.
2. `docker compose up -d --build --wait` ile uygulamayı başlat. Ardından `docker compose exec -T app npm run db:migrate:status` ile proje migration'larının `up` olduğunu ve `/api/health` yanıtını doğrula.
3. Uyuşmayan eski bir kayıt nedeniyle ileri migration durursa geçerli katılımcı ya da metin değerini kayıt sahibiyle doğrula ve açıkça düzelt. `users_id_role_unique` indeksi proje tablosunun değişikliğinden önce tamamlanmış olabilir. Bir kesintiden sonra gerçek tablo tanımlarını `SequelizeMeta` ile karşılaştır ve ileri migration'ı tekrar çalıştır.

Revizyon migration'ının geri alma yolu boş `projects` tablosu için kullanılabilir. Bu işlem, migration hesabında MySQL `LOCK TABLES` yetkisi gerektirir. Migration tabloyu aynı oturumda kilitler. Proje kaydı varsa sütunu kaldırmadan durur ve `SequelizeMeta` kaydı korunur. Bu koruma, daha önce kullanılmış bir revizyonun tekrar geçerli olmasını engeller.

Canlı ve veri içeren kurulumlarda şema düzeltmelerini yeni bir ileri migration ile uygula. Bakım süresince proje yazımlarını durdur ve revizyon denetimini destekleyen uygulama sürümü hazır olduğunda yeniden aç. Bir dağıtım sorununda yedeği ve mevcut revizyonları koruyarak ileri düzeltmeye geç. Geri alma ve yeniden uygulama testleri ayrı, geçici MySQL volume'unda çalışır.

### Proje yazım kuralları

- Başvuru içeriğini ve atamaları proje servisi üzerinden yaz. Yeniden atama mevcut proje satırını kilitler ve verilen kimliği kayıttaki diğer kimlikle birlikte doğrular. Servis iki kullanıcıyı artan kimlik sırasıyla paylaşımlı kilitler ve yazımı aynı transaction'da tamamlar. API yazımlarında sahiplik ve durum geçişi aynı kilit altında denetlenir. Başvurunun revizyonunu servis yönetir.
- MySQL, sabit üretilen katılımcı rolleri ve `users(id, role)` hedefine bağlı iki bileşik yabancı anahtar ile doğrudan SQL, model ve toplu yazımlarda da rolleri denetler. Bir kullanıcının bağlı olduğu proje varken rol değişikliği reddedilir. Bu güvence InnoDB ve etkin yabancı anahtar denetimlerine bağlıdır. Kısıtları kapatan yönetim işlemleri bu güvenceyi kaldırır.
- Tür ve durum kodları harfe ve sondaki boşluklara duyarlı `VARCHAR` alanlarıdır. Tür açıkça verilmelidir. Kesirli ilerleme, alanın model doğrulamasını çalıştıran Sequelize işlemlerinde reddedilir. Buna `Project.create`, doğrulama açıkken `save` ve `update` ile ilgili hook etkin olan `bulkCreate` dahildir. `Project.increment`, `progress` alanı için model doğrulamasını çalıştırmadan SQL aritmetiği uygular. Ham SQL ve model doğrulamasını atlayan yazımlarda MySQL, `TINYINT` değerini `CHECK` değerlendirmesinden önce yuvarlayabilir. Veritabanı saklanan ilerlemenin 0–100 aralığında olmasını denetler. Kesirli girdiyi reddetmek için yazımdan önce tam sayı doğrulaması gerekir.
- Proje servisinin katılımcı yanıtları yalnız `id`, `fullName` ve `role` içerir. Gelecekteki REST uçları sabit alan listeleriyle serileştirmeli ve istemciden Sequelize `include`, `scope` veya `attributes` seçenekleri almamalıdır. `withPassword` kimlik doğrulama sorgularına ayrılmıştır.

### Görüşme şeması ve iş kuralları

- `meetings` katılımcılarını `project_id` üzerinden okur. Zamanlar UTC olarak `DATETIME(3)` sütunlarında saklanır. API açık ofsetli ISO 8601 girdilerini doğrulanmış tarih nesnelerine dönüştürür. Arayüz giriş ve gösterim için `Europe/Istanbul` kullanır.
- Öğrenci etkin projesinde gelecekte başlayacak bir aralık için talep açar. `pending` talepler yer ayırmaz. Talep ve onay işlemleri, hem öğrencinin hem danışmanın tüm projelerindeki `approved` görüşmeleri kontrol eder. Aralık bitişi hariç tutulduğu için bitiş ve sonraki başlangıç aynı an olabilir.
- Görüşme yazımları önce proje satırını, sonra katılımcıları artan kimlik sırasıyla kilitler. Anahtarlı proje başvurusu, `project_submissions` yazımından önce iki katılımcıyı aynı sırayla kilitler. Böylece yabancı anahtarın öğrenci satırına aldığı örtük kilit sıralamayı bozmaz. Çakışma sorgusu ve görüşme yazımı aynı `READ COMMITTED` işlemi içindedir. [MySQL işlem izolasyonu](https://dev.mysql.com/doc/refman/8.4/en/innodb-transaction-isolation-levels.html) · [InnoDB yazma kilitleri](https://dev.mysql.com/doc/refman/8.4/en/innodb-locks-set.html)
- Görüşme servisi, eksik veya nesne olmayan girdiyi ve izinli metin kodu taşımayan `action` değerini `400 VALIDATION_ERROR` ile reddeder. Takvim, durum geçişleri ve görünür Unicode metin denetimi için görüşme servisini kullan. Doğrudan SQL yazımları yapısal kısıtlara ve daha dar metin kontrollerine tabidir.
- Danışman bekleyen talebi onaylar veya gerekçeyle reddeder. Öğrenci bekleyen talebi ya da başlamamış onaylı görüşmeyi iptal edebilir. Danışman yapılmayan, onaylı görüşmeyi gerekçeyle iptal eder veya bitişten sonra gerçekleşen görüşmenin sonucunu kaydeder. `rejected`, `cancelled` ve `completed` son durumlardır. Projeyi tamamlamak için açık görüşme kalmaması gerekir. Görüşme geçmişi proje silmeyi ve katılımcı değişikliğini engeller.

## Yerel geliştirme ve test

23 Aralık 2026 tarihindeki teslim hazırlığında 300 Jest/Supertest backend testi ve 54 Node.js frontend testi olmak üzere 354 otomatik test geçti. Vite üretim derlemesi tamamlandı. Temiz proje kopyasında ayrı Compose projesi ile on migration, iki servis sağlık kontrolü ve gerçek Chrome'da sentetik öğrenci/danışman akışı doğrulandı.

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

Bu komut rastgele adlandırılmış ayrı bir Compose projesi ve `academicflow_auth_test` şeması kullanır. Migration'ları, rol kısıtlarını ve her iki rolün girişini sınar. Proje, görüşme ve geri bildirim işlemleri gerçek HTTP ve MySQL üzerinde doğrulanır. Geri bildirim testleri erişim, sayfalama, Unicode, yanıtı kaybolan ve eşzamanlı gönderimler, proje tamamlama ve güvenli migration senaryolarını kapsar. Çıkışta yalnız oluşturulan test projesi ve test volume'u temizlenir.

Chrome ve Docker Desktop kuruluysa, üretim arayüzünü tarayıcıda gerçek API ile sınamak için çalıştır.

```powershell
npm.cmd run test:browser --prefix frontend
```

Tarayıcı testi ayrı bir Compose projesi, `academicflow_browser_test` şeması ve ayrı Chrome profili kullanır. Öğrenci kaydını, iki rolle girişi, rol sınırlarını ve responsive düzeni sınar. Ayrıca yerel form gönderiminin POST kaldığını, `AbortSignal.any()` devre dışıyken oturumun çalıştığını, bağlantı geri geldiğinde tek kontrol yapıldığını ve geciken yanıtların çıkışı veya gezinmeyi geçersiz kılmadığını doğrular. Test ortamı kapanırken kendi volume'u ve Chrome profili temizlenir.

Yerleşim kontrolleri Chrome'da %100 yakınlaştırmayla 320×640, 360×800, 390×844, 768×920, 1024×920, 1366×768, 1440×920 ve 1920×1080 boyutlarında çalışır. Testler yatay taşmayı ve etkin form alanlarının kenarlık kontrastını denetler. Tam sayfa görüntüleri için PowerShell'de komuttan önce `$env:ACADEMICFLOW_SCREENSHOTS = '1'` ayarlayın. Test, yazı tiplerinin yüklenmesini ve sonlu animasyonların bitmesini bekler. Görüntüler Git'in yok saydığı `.cache/academicflow-screens-*` altında saklanır.

Kayıt ekranında görsel üzerindeki büyük metinler için en az 3:1 ve açıklama metni için en az 4,5:1 kontrast, 360 ve 1366 piksel genişliklerde gerçek tarayıcı görüntüsünün arka plan pikselleriyle denetlenir.

Proje senaryoları sunucuda kaydedilen ancak yanıtı tarayıcıya ulaşmayan başvuruyu, düzenleme sırasında değişen proje durumunu ve liste işlemlerinden sonraki klavye odağını sınar. Mobil proje detayında durum, ilerleme ve yetkiye uygun işlemler açıklamadan önce gelir. 320×640 örneğinde danışmanın onay düğmesinin alt menüyle örtüşmediği kontrol edilir.

Genel bakış senaryosu iki rolün gerçek verilerini, boş hesabı, geri bildirim bağlantısını, kısmi ve tam API hatasını ve gecikmiş yanıtı sınar. Öğrenci panelinde uzun proje başlığının ilerleme göstergesini kapak dışına taşırmadığı doğrulanır. Mobil hesap menüsü 360 pikselde Escape, klavye odağı, rota değişimi ve tarayıcı geri gezinmesi açısından sınanır.

Görüşme senaryoları talep, onay, ret, iptal ve sonuç kaydını sınar. Chrome `America/New_York` saat dilimindeyken İstanbul tarih ve saatleri, kayıp yazma yanıtları, depolama hataları ve birden fazla sayfaya yayılan haftalık ajanda doğrulanır. Geri bildirim senaryoları önizleme, öğrenci ve danışman erişimi, sayfalama, depolama kurtarma, tamamlanmış proje ve geciken proje yanıtlarını kapsar.

Bildirim senaryosu öğrenci ile danışman arasındaki gerçek bildirim akışını, görünür ve gizli sekme davranışını, klavye odağını, kayıp okuma yanıtını ve hesap değişimini sınar. Aynı hesabın doğrulandığı gecikmeli toplu okuma sırasında tek oturum sorgusu yapıldığını, panel odağının korunduğunu ve yeni bildirimin okunmamış kaldığını da kontrol eder. Mobilde panel ve bildirim geçmişindeki hedef bağlantıların en az 44 piksel yüksekliğe sahip olduğu sınanır.

## Sürekli entegrasyon

[CI iş akışı](.github/workflows/ci.yml), `main` dalına yapılan push işlemlerinde ve bu dalı hedefleyen pull request'lerde tetiklenir. Ubuntu 24.04 üzerinde Node.js 26.x ve beraberindeki npm ile iki iş çalıştırır.

- **Otomatik testler ve üretim derlemesi.** Her iki paketi kendi kilit dosyasından `npm ci` ile kurar, backend ve frontend testlerini çalıştırır, Vite üretim çıktısını derler. npm indirme önbelleği iki kilit dosyasına göre belirlenir.
- **Docker Compose ve MySQL entegrasyonu.** `npm run test:mysql --prefix backend` komutu uygulama imajını derler, iki servisin sağlıklı olmasını bekler ve gerçek MySQL üzerinde migration döngüsünü, kimlik, proje ve görüşme API'lerini sınar. Test kendi Compose projesi, volume'u ve rastgele üretilen kimlik bilgileriyle çalışır. Compose'un yerel `.env` yüklemesi kapalıdır.

CI sonucunun başarılı olması için iki işin de geçmesi gerekir. Aynı Git ref'i için yeni bir çalışma tetiklendiğinde önceki çalışma iptal edilir. Sonuçlar ilk GitHub çalıştırmasından sonra deponun **Actions** sekmesinden izlenebilir. Chrome testi yukarıdaki yerel komutla çalıştırılır.

## Ekranlar

| Rota | Kullanım |
|---|---|
| `/` | Ziyaretçi için karşılama ekranı. Oturum açıksa ilgili rolün paneline yönlendirir. |
| `/login` | Öğrenci ve danışman için ortak giriş. |
| `/register` | Öğrenci kaydı. Kayıt tamamlandığında giriş ekranı açılır. |
| `/dashboard` | Oturumdaki role göre ilgili panele yönlendirir. |
| `/dashboard/student`, `/dashboard/advisor` | Role göre işlem kuyruğu, proje toplamları ve ilerleme, görüşme ajandası ve son geri bildirimler. |
| `/notifications` | Oturumdaki kullanıcının filtreli, sayfalı bildirim geçmişi. |
| `/projects` | Rol kapsamındaki projeler. Başlık, tür, durum ve sayfa seçimi URL'de saklanır. |
| `/projects/:projectId` | Açıklama, katılımcılar, ilerleme, karar notu ve duruma göre yapılabilen işlemler. |
| `/projects/new`, `/projects/:projectId/edit` | Öğrenci başvuru ve düzenleme formları. Danışman seçimi gerçek dizine bağlıdır. |
| `/meetings`, `/meetings/new` | Haftalık ajanda ve görüşme listesi. Öğrenci etkin bir proje için İstanbul saatine göre görüşme talep eder. |
| `/projects/:projectId/feedback` | Projenin geri bildirim günlüğü. Atanmış danışman etkin projeye not ekleyebilir. |
| `/advisors`, `/students` | Öğrenciye danışman dizini, danışmana kendi öğrenci dizini. |

React Context başlangıçta ve girişten sonra `GET /api/auth/me` ile oturumu doğrular. Açık panel, pencere tekrar odaklandığında veya görünürken 60 saniyede bir yeniden doğrulanır. Geçici ağ veya sunucu hatasında bağlantı geri geldiğinde tek bir kontrol yapılır. Yanıt `401` ise geçerli bir oturum bulunmadığı gösterilir. `403` ayrı ele alınır. Çıkış, bekleyen oturum kontrolünü iptal eder ve başarı bildirimi yalnız API `204` yanıtı verdiğinde gösterilir. Tarayıcı yerel depolamasına parola veya token yazılmaz.

Danışmanın onay veya ret isteğinde incelediği başvurunun revizyonu gönderilir. Çakışma durumunda arayüz güncel detayı getirir ve danışmandan yeni bir karar alır. Silme ve tamamlama işlemlerinde onay istenir.

Danışman ilerlemeyi %0–99 arasında günceller. %100 için **Projeyi tamamla** işlemini kullanır. Bekleyen veya onaylanmış görüşmeler tamamlamayı engelliyorsa **Görüşmeleri aç** bağlantısı yalnız o projenin görüşmelerini gösterir.

Bildirim bağlantıları proje detayını, geri bildirim günlüğünü veya projeye göre filtrelenmiş görüşme listesini açar. Hedef zaten açıksa da veriler yeniden alınır. Geri bildirim günlüğü en yeni kayıtların bulunduğu ilk sayfadan açılır.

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

## Proje ve danışman API'si

Bu uçlar geçerli oturum çerezi ister. Yazma istekleri izin verilen `Origin` başlığını, gövdeli istekler `application/json` kullanır. Bilinmeyen veya oturum kapsamı dışındaki proje kimliği `404`, rol ihlali `403`, geçersiz alan `400`, mevcut durumda yapılamayan işlem `409` döndürür.

| Metot ve yol | Yetki ve kullanım | Başarı |
|---|---|---|
| `GET /api/advisors` | Öğrenci. Danışman dizininde `id` ve `fullName`. | 200 |
| `GET /api/students` | Danışman. Kendi `active` ve `completed` projelerinden tekil öğrenci dizini. Alanlar `id` ve `fullName`. | 200 |
| `GET /api/projects` | Öğrencinin kendi projeleri veya danışmana atanan projeler. `q`, `type`, `status`, `page`, `pageSize` kabul edilir. | 200 |
| `POST /api/projects` | Öğrenci. `title`, `description`, `type`, `advisorId` zorunlu. Yeni başvuru `pending` ve `%0` ile başlar. `Idempotency-Key` ile tekrarlar aynı projeyi kullanır. `Location` başlığı proje detayını gösterir. | 201 |
| `GET /api/projects/:projectId` | Projeye atanmış öğrenci veya danışman. Yanıt başvurunun `revision` değerini içerir. | 200 |
| `PATCH /api/projects/:projectId` | Öğrenci. Kendi `pending` veya `rejected` projesinin içerik alanlarını günceller. | 200 |
| `DELETE /api/projects/:projectId` | Öğrenci. Görüşme ve geri bildirim geçmişi bulunmayan kendi `pending` veya `rejected` projesini gövdesiz istekle siler. | 204 |
| `PATCH /api/projects/:projectId/tracking` | Atanmış danışman. Karar verir, ilerlemeyi günceller veya projeyi tamamlar. | 200 |

Güvenli tekrar için `Idempotency-Key` başlığına 32 küçük harfli onaltılık karakterden oluşan rastgele bir anahtar gönder. Öğrenci kimliği oturumdan alınır. Aynı öğrencinin aynı anahtar ve aynı alan değerleriyle gönderimi, ilk projenin güncel temsilini `201` ve aynı `Location` ile döndürür. Farklı içerik `409 PROJECT_SUBMISSION_CONFLICT`, silinmiş veya artık erişilemeyen proje `410 PROJECT_SUBMISSION_GONE`, geçersiz anahtar `400 VALIDATION_ERROR` döndürür. Bilinçli olarak ayrı bir başvuru açarken yeni anahtar kullan. Başlıksız eski API istemcileri her geçerli istekte yeni proje oluşturur.

Arayüz, başvuru anahtarını aynı tarayıcı sekmesinde öğrenciye göre saklar. Oluşturma isteği ancak anahtar sekme depolamasından geri okunabilirse gönderilir. Depolama kotası dolduğunda veya erişim engellendiğinde form, açık taslağı korur ve kullanıcıya tekrar denemeden önce depolamaya erişimi açmasını veya yer açmasını bildirir. Sayfa yenilenirse aynı bilgileri yeniden girerek önceki anahtarla gönderimi doğrulayabilirsin. Sekme kapatılırsa önce proje listesinden sonucu kontrol et.

İçerik düzenlemesi `title`, `description` ve `type` alanlarından en az birini kabul eder. `pending` projede `advisorId` tek başına veya içerikle birlikte değişebilir. Arayüz yalnız değişen ve izin verilen alanları gönderir. Durum çakışmasında güncel projeyi getirir ve taslağı açık formda korur. `rejected` projeyi yeniden göndermek için ayrı, kullanıcı onaylı bir PATCH gövdesi kullanılır. `{"action":"resubmit","advisorId":2}` seçilen danışmana yönlendirir, durumu `pending` yapar ve önceki karar notunu temizler.

Danışman takibinde `approve` bekleyen projeyi etkinleştirir ve isteğe bağlı `decisionNote` alır. `reject` bekleyen projeyi reddeder ve görünür içerikli `decisionNote` ister. Başlık ve açıklamada da görünür içerik aranır. Birleşik Unicode karakterleri ve emoji dizileri kullanılabilir. `update_progress` etkin projede 0–99 arası tam sayı `progress` alır. `complete` etkin projeyi `%100` ile tamamlar. Her eylem yalnız kendisine ait alanları kabul eder.

Proje tamamlanırken `pending` veya `approved` görüşme varsa `409 PROJECT_HAS_OPEN_MEETINGS` döner. Silme ve katılımcı değişikliği için proje durumu uygun olduğunda geçmiş denetlenir. Görüşme geçmişi varsa `409 PROJECT_HAS_MEETINGS`, yalnızca geri bildirim geçmişi varsa `409 PROJECT_HAS_FEEDBACK` döner.

Onay ve ret gövdesinde incelenen projenin detay yanıtındaki `revision` değeri pozitif JSON tam sayısı olarak `expectedRevision` alanına yazılır. Onay için örnek gövde `{"action":"approve","expectedRevision":3}`. Ret aynı revizyon alanıyla birlikte `decisionNote` ister. Eksik veya geçersiz revizyon `400 VALIDATION_ERROR` döndürür. Başvuru değiştiyse yanıt `409 PROJECT_REVISION_CONFLICT` olur. Arayüz yeni detayı yükleyip danışmandan yeni karar almalıdır.

`revision` sunucu tarafından belirlenir ve `1` ile başlar. İçerik veya katılımcı değişikliği revizyonu bir artırır. Yeniden gönderim, danışman aynı kalsa bile revizyonu bir artırır. Aynı içeriğin tekrar kaydı ve danışman takip işlemleri revizyonu artırmaz.

DELETE, `Content-Encoding` belirtilmediğinde veya `identity` olduğunda gövdeyi en fazla 64 KiB ile denetler. Bu sınırı aşan gövde `413 BODY_TOO_LARGE`, sınır içindeki boş olmayan gövde `400 UNEXPECTED_BODY` döndürür. Gzip ve diğer desteklenmeyen içerik kodlamalarına sahip gövdeler boyut kontrolünden önce `415 UNSUPPORTED_BODY` ile reddedilir. Sıkıştırılmış veri açılmaz. Gövdesiz istek `204` ile tamamlanır.

Proje uçlarında sorgu parametrelerini `GET /api/projects` kabul eder. Bilinmeyen veya tekrarlanan parametreler, bozuk yüzde kodlaması ve geçersiz UTF-8 `400` döndürür. Liste `{ data, meta: { page, pageSize, total } }` döndürür. Varsayılanlar sayfa 1 ve 10 kayıt, sayfa boyutu üst sınırı 50'dir. `q`, başlıkta alt dize arar ve `%` ile `_` karakterlerini düz metin olarak işler. Filtreler ve toplam aynı rol kapsamını kullanır. Sonuçlar `createdAt DESC, id DESC` sırasındadır. Proje yanıtlarındaki katılımcı nesneleri `id`, `fullName` ve `role` alanlarını içerir.

## Rol odaklı genel bakış

Öğrenci genel bakışta proje durumlarını, etkin projelerin ilerlemesini, düzeltilip yeniden gönderilebilecek başvuruları, bekleyen görüşmeleri ve danışman notlarını görür. Danışman karar bekleyen başvuruları ve görüşme taleplerini, atandığı öğrencilerin sayısını, etkin projeleri ve yazdığı son notları görür. Satırlar proje detayına, ilgili görüşme filtresine veya projenin geri bildirim günlüğüne gider.

`GET /api/dashboard` oturum gerektirir, sorgu parametresi kabul etmez ve `Cache-Control: no-store` ile `{ data: { asOf, viewer, projects, meetings, feedback } }` döndürür. Sunucu `viewer` alanındaki kimliği ve rolü doğrulanmış oturumdan alır. Arayüz yalnızca kimliği doğrulanmış oturumla eşleşen verileri gösterir. Oturum kontrolü sürerken panel verileri gizlenir.

Toplamlar ve listeler aynı MySQL `REPEATABLE READ` işleminde okunur. Proje toplamı etkin, onay bekleyen, tamamlanan ve reddedilen başvuruları içerir. Öğrenci reddedilenleri yeniden gönderilebilir başvuru olarak görür. Danışmanın öğrenci sayısı `/api/students` diziniyle aynı kapsamdadır ve etkin veya tamamlanmış projesi olan benzersiz öğrencileri sayar. Etkin proje listesi beş, başvuru kuyruğu ve her görüşme veya geri bildirim listesi dört kayıtla sınırlıdır. Etkin projeler ve öğrenciye dönen başvurular son güncellenenden, danışman kuyruğu en eski güncellenenden başlar. Bekleyen ve yaklaşan görüşmeler başlangıç zamanına göre artan sıradadır ve yaklaşan liste yalnız `asOf` sonrasında başlayan onaylı görüşmeleri içerir. Notlar en yeni tarihten başlar ve en çok 220 karakterlik düz metin özeti içerir. Eşit zamanlarda kimlik sırası kullanılır. Tarih ve saatler panelde İstanbul saatine çevrilir.

Bir bölüm okunamazsa o bölüm `null`, boş listeler ise `[]` döner. Tüm bölümler okunamazsa uç standart `500` hata yanıtını kullanır. Mevcut proje, görüşme ve geri bildirim uçlarının sözleşmeleri geçerliliğini korur.

## Bildirim API'si

Tüm uçlar oturum çerezi gerektirir ve `Cache-Control: no-store` döndürür. Alıcı oturumdan alınır. PATCH istekleri izinli `Origin` ile gövdesiz gönderilir. Arayüz ayrıca `X-AcademicFlow-Viewer: rol:kimlik` başlığını gönderir. Başlık çerezden doğrulanan hesapla eşleşmezse istek `409 NOTIFICATION_SESSION_CHANGED` ile durur. Başlık sağlanmadığında mevcut istemcilerin oturum çerezi sözleşmesi geçerlidir.

| İşlem | Başarı yanıtı |
|---|---|
| `GET /api/notifications?status=all&page=1&pageSize=10` | `200 { data, meta: { page, pageSize, total, unreadTotal } }`. `includePreview=1` ile ayrıca `preview` döner. |
| `GET /api/notifications/unread-count` | `200 { data: { count } }` |
| `PATCH /api/notifications/:notificationId/read` | `204`, gövde boş. Bulunmayan veya başka kullanıcıya ait bildirim `404 NOTIFICATION_NOT_FOUND` döndürür. |
| `PATCH /api/notifications/read-all` | `200 { data: { updated } }`. Sayaç yalnız bu işlemde ilk defa okunan kayıtları içerir. |

Liste `all`, `read` veya `unread` filtresini kabul eder. Varsayılan değerler `all`, sayfa 1 ve 10 kayıttır. Sayfa boyutu üst sınırı 50'dir. Liste `createdAt DESC, id DESC` sıralamasını kullanır. `total` geçerli filtreye göre toplamı, `unreadTotal` tüm okunmamış bildirimlerin sayısını verir. İsteğe bağlı `includePreview=1`, filtreden bağımsız son dört kaydı `preview` alanında döndürür. Toplamlar, liste ve önizleme aynı `REPEATABLE READ` anlık görüntüsünden okunur. Yeni kayıtlar ayrı sayfa istekleri arasında sayfa sınırlarını değiştirebilir. Geçersiz sayısal bildirim kimlikleri ve geçersiz sorgular `400 VALIDATION_ERROR` döndürür. Bildirim kimliği yol bileşeninde bozuk URL kodlaması `400 INVALID_PATH` döndürür. İzin verilmeyen istek kaynağı `403 INVALID_ORIGIN` döndürür. İstek gövdesi gönderilirse `400 UNEXPECTED_BODY` uygulanır, büyük veya desteklenmeyen kodlamalı gövdeler ortak `413` ve `415` sözleşmesini izler.

Her bildirim `id`, `type`, `createdAt`, `readAt` ve `target` alanlarını içerir. Zamanlar ISO 8601 UTC biçimindedir ve `readAt` değeri `null` ise bildirim okunmamıştır. Tekil ve toplu işlemler ilk okunma zamanını korur. Toplu okuma, alıcının satırını kilitlediğinde tamamlanmış okunmamış kayıtları işaretler. Kilitten sonra kaydedilen bildirimler okunmamış kalır.

| Tür | Alıcı |
|---|---|
| `project_submitted`, `project_resubmitted`, `project_assigned` | Yeni başvurunun, yeniden gönderimin veya bekleyen projedeki yeni atamanın danışmanı |
| `project_approved`, `project_rejected`, `project_progress_changed`, `project_completed` | Projenin öğrencisi |
| `meeting_requested` | Projenin danışmanı |
| `meeting_approved`, `meeting_rejected`, `meeting_completed` | Projenin öğrencisi |
| `meeting_cancelled` | İptali yapmayan proje katılımcısı |
| `feedback_created` | Projenin öğrencisi |
| `unavailable` | Hedefi silinmiş veya artık erişilemeyen kişisel geçmiş öğesi |

Arayüz olay metnini `type` üzerinden oluşturur ve proje başlığını düz metin olarak gösterir. `target` varsa `kind`, `projectId` ve `projectTitle` içerir. `kind: 'project'` için `/projects/:projectId`, `kind: 'meeting'` için `/meetings?projectId=…&view=list`, `kind: 'feedback'` için `/projects/:projectId/feedback` açılır. Görüşme hedefi `meetingId`, geri bildirim hedefi `feedbackId` içerir. `target: null` için bağlantısız genel bir mesaj gösterilir. Geçmiş ve okunmamış sayaç bu öğeleri de içerir. Hedef sayfaların mevcut yetki kontrolleri geçerlidir.

Bildirim yazımı akademik değişikliğin transaction'ına dahildir. Anahtarlı oluşturma tekrarları ve değişmeyen ilerleme yeni bildirim oluşturmaz. Farklı ilerleme güncellemeleri ayrı bildirim üretir. Danışman değişikliğiyle yeniden gönderim yalnız bir yeniden gönderim olayı üretir. Önceki danışmanın geçmişinden proje hedefi ve olay ayrıntısı kaldırılır. Bildirimde geri bildirim metni, görüşme notu veya karar gerekçesi saklanmaz.

Başlıktaki çan son dört bildirimi açar. Geçmiş sayfası Tümü, Okunmamış ve Okunan filtreleriyle sunucuda sayfalanır. Geçmiş veya önizleme açıkken sayaç aynı liste yanıtından beslenir. Yalnız çan görünüyorsa sayaç ucu kullanılır. Görünür sekmede 30 saniyede bir ve odak veya görünürlük sonrası oturum doğrulandığında veriler güncellenir. Aynı hesabın yeniden doğrulanması devam eden okuma işlemini ve satırları korur. Okuma yanıtı kaybolursa sayaç ve açık listeler yeniden alınır. PATCH isteği otomatik tekrarlanmaz. Hesap değişince önceki hesabın istekleri iptal edilir ve verileri temizlenir.

## Geri bildirim günlüğü

Proje detayındaki **Geri bildirim günlüğünü aç** bağlantısı, `/projects/:projectId/feedback` sayfasına gider. Öğrenci ve danışman kendi projelerindeki notları sayfalı olarak okur. Yazar ve İstanbul saatine göre tarih her notla birlikte görünür. Metin satır sonları korunarak düz metin olarak gösterilir.

Atanmış danışman etkin projede notu önizler ve gönderir. Metin sayacı UTF-8 baytlarını gösterir. Anahtar ve gönderilen metin, kullanıcı ve proje kapsamında aynı sekmenin `sessionStorage` alanında doğrulanmadan istek başlamaz. Yanıt belirsizse **Aynı geri bildirimi tekrar gönder** işlemi, proje tamamlandıktan sonra da sonucu kurtarır. **Depolamayı tekrar kontrol et** düğmesi yazma ve geri okumayı sınar. Başarılı yanıt, ilgili kaydın bulunduğu sayfayı ve güncel toplamı gösterir.

Gönderilmemiş taslaklar kullanıcı ve proje bazında açık sekmenin belleğinde tutulur ve uygulama içinde gezinirken korunur. Taslak varken çıkışta uyarı gösterilir. Tarayıcı desteklediğinde sekme kapatma ve sayfa yenilemede de uyarı gösterir. Bellekteki taslak, sekme yeniden yüklenirse kaybolabilir.

## Geri bildirim API'si

Her iki uç oturum çerezi gerektirir ve `Cache-Control: no-store` döndürür. Bir kayıt `id`, `projectId`, `advisorId`, `body` ve UTC ISO 8601 biçiminde `createdAt` alanlarını içerir. Arayüz metni düz metin olarak göstermeli ve tarihleri İstanbul saatine çevirmeli.

| Uç | Yetki ve istek | Başarı |
|---|---|---|
| `GET /api/projects/:projectId/feedback` | Projedeki öğrenci veya atanmış danışman. Tamamlanan projeler de okunabilir. İsteğe bağlı `page` ve `pageSize` pozitif tam sayıdır. | `200 { data, meta: { page, pageSize, total } }` |
| `POST /api/projects/:projectId/feedback` | Atanmış danışman. Yeni kayıt için etkin proje, izinli `Origin`, `Idempotency-Key` ve en fazla 400 KiB sıkıştırılmamış `application/json` gerekir. Gövde yalnız `{"body":"Geri bildirim metni"}` alanını kabul eder. | `201 { data }` |

Sıra `createdAt DESC, id DESC` biçiminde kararlıdır. Varsayılan sayfa 1 ve sayfa boyutu 10'dur. En fazla 50 kayıt istenebilir. `total` yalnız ilgili projenin kayıtlarını sayar. Sayfa aralık dışındaysa aynı toplamla boş `data` döner. İki sayfa isteği arasında yeni kayıt eklenirse sayfa sınırları kayabilir ve bir kayıt sonraki sayfada tekrar görünebilir. Yazma ucu sorgu parametresi kabul etmez.

İstek gövdesi UTF-8 olmalıdır. Bozuk UTF-8, JSON ayrıştırılmadan önce `400 INVALID_JSON` ile reddedilir. Başka bir karakter kümesi `415 UNSUPPORTED_BODY` alır. Metin 65.535 UTF-8 baytla sınırlıdır. Boş, görünürde boş veya biçimsiz Unicode metin reddedilir. Metin olduğu gibi saklanır. 400 KiB taşıma sınırı JSON kaçışlarının metni genişletebilmesine izin verir. Yazar kimliği doğrulanmış oturumdan alınır.

Her bağımsız kayıt için 32 küçük harfli onaltılık karakterlik rastgele bir `Idempotency-Key` saklayın. Yanıt belirsizse aynı proje, anahtar ve birebir aynı metinle tekrar gönderin. Eşleşen kayıt, danışman erişimi sürdüğü sürece proje tamamlanmış olsa bile aynı `201` yanıtıyla döner. Aynı anahtar ve farklı metin `409 FEEDBACK_REQUEST_CONFLICT` alır. Aynı metinle bilinçli yeni kayıt için yeni anahtar kullanın.

Geçersiz kimlik, sorgu, anahtar veya metin `400 VALIDATION_ERROR`, bozuk JSON `400 INVALID_JSON` alır. Oturum yoksa `401 AUTH_REQUIRED`, rol veya Origin uygun değilse `403 FORBIDDEN` ya da `403 INVALID_ORIGIN`, proje bulunamazsa veya erişim kapsamı dışındaysa `404 PROJECT_NOT_FOUND` döner. Yeni kayıt için proje etkin değilse `409 INVALID_PROJECT_STATE` döner. Taşıma sınırı `413 BODY_TOO_LARGE`, desteklenmeyen gövde kodlaması `415 UNSUPPORTED_BODY` ile bildirilir.

Yazım önce projeyi, ardından katılımcıları artan kimlik sırasıyla kilitler. Geçmiş, proje silmeyi ve katılımcı değiştirmeyi `409 PROJECT_HAS_FEEDBACK` ile engeller. Geçerli proje tamamlama işlemi geçmişi korur.

## Görüşme ajandası

- `/meetings` iki role açıktır. Haftalık görünüm görüşmeleri İstanbul'daki başlangıç gününe yerleştirir. Dar ekranda günler dikey olarak sıralanır. Arayüz gerekli API sayfalarını okuyup haftayı tamamlar. Tüm kayıtlar görünümü proje ve durum filtrelerini ve sayfa numarasını sunucuya iletir.
- Öğrenciler `/meetings/new` veya etkin proje detayından talep açabilir. Form İstanbul saatini açık ofsetli ISO 8601'e çevirir ve desteklenmeyen tarihleri ilgili alanda bildirir. Sonucu belirsiz bir talebin anahtarı ve içeriği, öğrenciye özel bir `sessionStorage` kaydında aynı sekme için korunur. Depolama geri geldiğinde form, pencere yeniden odaklandığında veya gönderim denendiğinde eski talebi bulur. Gönderim kullanıcının onayını bekler ve yeni taslak ayrı kalır. Anahtarın saklandığı doğrulanınca istek gönderilir. Başarılı veya kesin olarak reddedilmiş taleplerin tekrar kaydı temizlenir.
- Görüşme ayrıntısı rol ve duruma uygun işlemleri, karar gerekçesini ve sonucu gösterir. Görüşme bitişi geçince, açık diyalogdaki tamamlama seçeneği güncellenir. Durum isteği belirsiz veya çakışmalıysa arayüz proje filtreli listeden güncel kaydı arar. Seçili işlem geçersiz hale gelirse odak diyalog başlığına taşınır. Kullanıcının kararı otomatik tekrarlanmaz. Ajandadaki çakışma işareti yüklenen takvim kayıtlarına dayanır. Sunucu tüm yetkili katılımcı kayıtlarında çakışmayı kontrol eder.
- Genel bakış yaklaşan onaylı görüşmeler ile bekleyen talepleri planlanan başlangıç sırasıyla gösterir. Proje detayı ilgili görüşme geçmişine bağlantı verir.

## Görüşme listeleme API'si

`GET /api/meetings` oturum çerezi gerektirir. Öğrenci kendi projelerine, danışman kendisine atanan projelere bağlı görüşmeleri görür. Yetki dışındaki ve bulunmayan proje filtresi aynı boş sonucu döndürür.

- İsteğe bağlı `projectId` ve `status` filtreleri beraber kullanılabilir. Durum değerleri `pending`, `approved`, `rejected`, `cancelled` ve `completed`.
- `page` varsayılanı 1, `pageSize` varsayılanı 10 ve üst sınırı 50. Sonuçlar `startsAt DESC, id DESC` sırasındadır. `total`, yetki kapsamına ve filtrelere uyan tüm kayıtların sayısıdır.
- `200` yanıtı `{ data, meta: { page, pageSize, total } }` biçimindedir. Görüşme kaydı kimliği, proje kimliğini, durumu, UTC zamanlarını, notları ve sonucu içerir. İç içe `project` alanında `id` ve `title` bulunur.
- Hatalı, bilinmeyen veya tekrarlanan sorgu parametreleri `400 VALIDATION_ERROR` döndürür. Oturum yoksa `401`, rol uygun değilse `403` döner.

## Görüşme yazma API'si

Yazma uçları geçerli oturum çerezi, izinli `Origin` ve en fazla 64 KiB `application/json` gövdesi gerektirir. Başarılı yanıtlarda `{ data }` içinde `id`, `projectId`, `startsAt`, `endsAt`, `status`, `requestNote`, `decisionNote`, `outcome`, `createdAt` ve `updatedAt` döner. Tarihler UTC ISO 8601, boş notlar `null` olarak serileştirilir.

### `POST /api/projects/:projectId/meetings`

Öğrenci kendi etkin projesinde `startsAt`, `endsAt` ve isteğe bağlı `requestNote` ile talep oluşturur. Yeni talep `pending` durumunda `201` döner. Başlangıç gelecekte olmalı ve bitiş başlangıçtan sonra gelmeli. Her iki tarih açık zaman dilimi taşımalı. `2026-12-11T10:30:00+03:00` ve `2026-12-11T07:30:00.125Z` bu biçime örnektir. Saniye isteğe bağlıdır. Kesir kullanılırsa 1–3 basamak kabul edilir. Ofsetsiz değerler, `-00:00`, geçersiz takvim tarihleri ve geçersiz saatler reddedilir.

Her mantıksal talep için `Idempotency-Key` başlığında 32 küçük harfli onaltılık karakterden oluşan rastgele bir anahtar gönder. Yanıt kaybolursa aynı proje, anahtar ve içerikle tekrar gönder. Görüşmenin başlangıç anı geçmiş olsa bile sunucu aynı görüşmenin güncel halini `201` ile döndürür. Aynı anahtarla farklı zaman veya not gönderilirse `409 MEETING_REQUEST_CONFLICT` döner. Eşdeğer UTC anları aynı zaman kabul edilir. Ayrı bir talep için yeni anahtar kullan. İstemci, sonuç kesinleşene kadar anahtarı aynı tarayıcı sekmesindeki yeniden yüklemelerde de korumalıdır.

### `PATCH /api/meetings/:meetingId/status`

Gövde `action` ve gerekiyorsa aşağıdaki açıklama alanını içerir. Başarıda güncellenen kayıt `200` döner.

| `action` | Kim ve ne zaman | Ek alan | Son durum |
|---|---|---|---|
| `approve` | Atanan danışman, gelecekte başlayacak çakışmasız bir `pending` talepte | — | `approved` |
| `reject` | Atanan danışman, `pending` talepte | `decisionNote` zorunlu | `rejected` |
| `cancel` | Öğrenci kendi `pending` talebinde veya başlamamış `approved` görüşmesinde | — | `cancelled` |
| `cancel` | Atanan danışman, yapılmamış `approved` görüşmede | `decisionNote` zorunlu | `cancelled` |
| `complete` | Atanan danışman, `approved` görüşmenin bitişi geçtikten sonra | `outcome` zorunlu | `completed` |

Geçersiz alan, tarih veya anahtar `400 VALIDATION_ERROR`, bozuk JSON `400 INVALID_JSON` döndürür. Oturumsuz istek `401`, yanlış rol veya geçersiz `Origin` `403`, kayıt yoksa ya da proje kullanıcı kapsamı dışındaysa `404` alır. Onaylı başka görüşme ile çakışmada `409 MEETING_TIME_CONFLICT`, geçersiz proje durumunda `409 INVALID_PROJECT_STATE` döner. Yeni talep ve onay işlemleri, çakışma kontrolünden sonra yazımdan hemen önce başlangıç zamanını yeniden doğrular. Başlangıç anına ulaşılmışsa `409 MEETING_START_PASSED` döner. Uygulanmış bir durum komutu tekrar gönderilirse `409 INVALID_MEETING_STATE` döner. Yanıtın ulaşıp ulaşmadığı belirsizse görüşme listesinden güncel durum kontrol edilebilir.

## Yapay zekâ kullanımı

ChatGPT/Codex, teknik planlama, uygulama altyapısı, veri modeli, arayüz, kaynak kod üretimi ve düzenleme, testler, hata düzeltmeleri, Docker, CI ve dokümantasyon çalışmalarında aktif olarak kullanıldı. Geliştirme görevleri, tasarım tercihleri, bağımsız denetim talepleri ve commit kararları öğrenci tarafından yönlendirildi. Yapay zekâ doğrudan kod üretimine de katkı verdi. Context7 MCP teknik dokümantasyon araştırmasında kullanıldı.

Meridyen araştırma rölyefi bu proje için OpenAI ImageGen ile üretildi. Yerel [WebP görseli](frontend/src/assets/research-relief.webp) karşılama, oturum ve öğrenci panelindeki etkin proje yüzeyinde kullanılır. Kapak deseni CSS ile oluşturulur. Bu görseller akademik ölçüm veya araştırma sonucu içermez. Prototipin belirli bir örnek teze ait kıyı illüstrasyonu üretim projesi kapaklarına aktarılmadı.

Inter ve Manrope Google Fonts'tan alınan yerel Latin ve Latin Extended WOFF2 dosyalarıyla sunulur. Fontlar SIL Open Font License 1.1 kapsamındadır. Lisans metinleri `frontend/public/licenses/` altında tutulur ve üretim derlemesiyle Docker imajına aktarılır. Tarayıcı testi dağıtılan `/licenses/inter-OFL.txt` ve `/licenses/manrope-OFL.txt` yanıtlarının kaynak lisans metinleriyle birebir eşleştiğini denetler. [Inter lisansı](frontend/public/licenses/inter-OFL.txt) · [Manrope lisansı](frontend/public/licenses/manrope-OFL.txt)

## Bilinen sınırlamalar ve sonraki geliştirmeler

- Açık öğrenci kaydı e-posta sahipliğini doğrulamıyor. Çıkış çerezi kaldırır, daha önce ele geçirilmiş bir JWT süresi dolana kadar geçerli kalabilir.
- Giriş hız sınırları tek Express sürecinin belleğindedir. Canlı ters proxy dağıtımı, HTTPS ve sunucu tarafı oturum iptali ayrıca değerlendirilmelidir.
- Haftalık ajanda gerekli görüşme sayfalarını okur. Tarih aralığı filtresi ve yoğun veri kümelerinde sorgu performansı optimizasyonu sonraki çalışmalara bırakıldı.
- Önceki üretim bağımlılığı denetiminde backend için yedi orta düzey bulgu izleniyordu. Uyumlu paket sürümleri ve MySQL sorgu yürütme zaman sınırı teknik takip listesindedir.
- İngilizce arayüz, yönetici paneli, e-posta/push bildirimleri ve canlı demo dönem ödevi tesliminin dışındaki geliştirmelerdir.

Güvenlik ve performans konularının ayrıntılı takibi [PROJECT_PLAN.md](PROJECT_PLAN.md) içindedir.
