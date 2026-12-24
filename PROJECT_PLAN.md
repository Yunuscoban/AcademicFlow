# AcademicFlow proje planı

Son güncelleme **23 Aralık 2026**. Aşama **Akademik final teslim hazırlığı**.

## 1. Hedef ve iş akışları

AcademicFlow, BMB315 dersi için öğrenci ile danışman arasındaki tez ve bitirme projesi sürecini yönetir. Danışman seçimi proje üzerinden yapılır. Her projenin bir öğrencisi ve bir danışmanı vardır. Öğrencinin birden fazla projesi olabilir.

| Rol | Yapabildikleri |
|---|---|
| Öğrenci | Halka açık kayıt ve giriş, kişisel panel, danışman dizini, kendi projelerini oluşturma ve takip etme, uygun durumdaki projelerini düzenleme veya silme, reddedilen talebi yeniden gönderme, kendi geri bildirimlerini okuma, görüşme isteme ve izin verilen görüşmeleri iptal etme |
| Danışman | Giriş, kişisel panel, kendisine yönlendirilen projeler ve onaylanmış projelerindeki öğrenci listesi, proje kararı ve ilerleme güncellemesi, geri bildirim yazma, görüşme onayı veya reddi, iptal ve görüşme sonucu kaydı |
| Kurulum operatörü | Uygulamanın çalıştığı güvenilir ortamda komut satırından danışman hesabı oluşturma |

### Proje durumları

| Başlangıç | İşlem ve yetki | Sonuç |
|---|---|---|
| Yeni | Öğrenci başlık, açıklama ve tür (`thesis` veya `graduation_project`) girer, dizinden danışman seçer. | `pending`, ilerleme %0 |
| `pending` | Öğrenci içeriği ve danışman seçimini günceller veya projeyi siler. | `pending` veya silinmiş kayıt |
| `pending` | Danışman talebi onaylar veya gerekçe girerek reddeder. | `active` veya `rejected` |
| `rejected` | Öğrenci içerik düzenler, projeyi siler veya seçtiği danışmana yeniden gönderir. Yeniden gönderimde önceki karar gerekçesi temizlenir. | `rejected`, silinmiş kayıt veya `pending` |
| `active` | Danışman ilerlemeyi 0–99 aralığında tam sayı olarak günceller veya açık görüşme kalmadığında projeyi tamamlar. | `active` veya `completed` (%100) |

Öğrenci kendi projesinde düzenleme ve yeniden gönderme işlemlerini ayrı düğmelerden başlatır. Reddedilen projede danışman değişimi yeniden gönderim sırasında yapılır. Görüşme talebi yalnız `active` projede açılır. Danışman geri bildirimini `active` projede yazar ve tamamlanmış projede geçmişi görüntüleyebilir. `completed` proje geçmişi görüntülemeye açıktır. Proje üzerinde açık görüşme, `pending` veya `approved` görüşme anlamına gelir.

### Görüşme durumları

| Başlangıç | İşlem ve yetki | Sonuç |
|---|---|---|
| Yeni | Öğrenci kendi etkin projesinde, gelecekte başlayan ve bitişi başlangıçtan sonra olan bir aralık ister. | `pending` |
| `pending` | Danışman gelecekteki boş aralığı onaylar veya gerekçe ile talebi reddeder. | `approved` veya `rejected` |
| `pending` | Öğrenci talebini iptal eder. | `cancelled` |
| `approved` | Öğrenci başlangıçtan önce iptal eder. Danışman, görüşme yapılmadıysa gerekçe ile iptal edebilir. | `cancelled` |
| `approved` | Danışman bitişten sonra yapılmış görüşmenin sonucunu girer. | `completed` |

`rejected`, `cancelled` ve `completed` son durumlardır. Yeni saat için yeni talep açılır. Vakti geçen bekleyen talepler reddedilebilir veya iptal edilebilir. API, ofset içeren ISO 8601 tarihlerini alır ve UTC saklar. Arayüz tarihi `Europe/Istanbul` saat diliminde gösterir.

Onaylı görüşme, danışman ve öğrenci için saat aralığını ayırır. Yeni talepte ve onay anında her iki katılımcının tüm projelerindeki onaylı görüşmeler kontrol edilir. Aralıklar `[startsAt, endsAt)` olarak değerlendirilir. Böylece bitiş ve sonraki başlangıç aynı an olabilir. Bekleyen talepler onay sırasına kadar yer ayırmaz. Çakışma sorgusu bitince ve yazımdan hemen önce başlangıç saati yeniden doğrulanır. `startsAt <= now` ise işlem `409 MEETING_START_PASSED` ile durur. Aynı anahtarla başarıyla kaydedilmiş bir talebin tekrarı, başlangıç saati geçmiş olsa bile mevcut kaydı döndürür.

## 2. Mimari

| Parça | Sorumluluk |
|---|---|
| `frontend/` | React ve React Router, korumalı rotalar, React Context ile oturum ve rol bilgisi, Vite ve Tailwind CSS. Sayfalar, ortak bileşenler ve API istemcisi ayrı dosyalarda tutulur. |
| `backend/` | Express ve JavaScript. Route istek yolunu, middleware kimlik ve rol denetimini, validation istek şemasını, controller HTTP yanıtını, service iş kurallarını ve model ilişkileri yönetir. Kaynak sahipliği ve transaction kontrolleri service katmanındadır. Express uygulaması ağ dinleyicisinden ayrı dışa aktarılır. |
| `backend/migrations/` | Sequelize CLI ile sıralı ve sürümlü MySQL migration dosyaları. Uygulanan sürümler `SequelizeMeta` tablosunda izlenir. |
| Depo kökü | Compose, Docker derleme yapılandırması ve gizlisiz yapılandırma örneği. Ön ve arka uç npm kilit dosyaları kendi klasörlerinde tutulur. |

Yerel geliştirmede Vite `/api` isteklerini Express'e iletir. Compose çalıştırmasında Express derlenmiş React dosyalarını ve API'yi aynı adresten sunar. SPA geri dönüşü tarayıcı sayfalarına uygulanır. Bilinmeyen `/api` istekleri JSON 404 alır.

Windows geliştirme ve Docker ortamında Node.js 26 LTS kullanılır. Backend Express 5, Sequelize 6 ve `mysql2` ile MySQL 8.4 LTS'ye bağlanır. Sequelize CLI migration dosyaları ve backend CommonJS, Vite kodu ES modülleri kullanır. React, Vite, Tailwind, backend ve test bağımlılıklarının kesin sürümleri npm kilit dosyalarındadır. Bcrypt 6 ile parola hashleme Windows ve Linux konteynerinde doğrulandı. [Node.js sürümleri](https://nodejs.org/en/about/previous-releases) · [Express sürüm desteği](https://expressjs.com/en/support/) · [Sequelize sürüm desteği](https://sequelize.org/releases/) · [Sequelize migration rehberi](https://sequelize.org/docs/v6/other-topics/migrations/) · [Vite gereksinimleri](https://vite.dev/guide/) · [MySQL 8.4 referans kılavuzu](https://dev.mysql.com/doc/refman/8.4/en/)

## 3. Veri modeli ve ERD

```mermaid
erDiagram
    USERS ||--o{ PROJECTS : "öğrenci olarak oluşturur"
    USERS ||--o{ PROJECTS : "danışman olarak değerlendirir"
    USERS ||--o{ PROJECT_SUBMISSIONS : "başvuru anahtarı saklar"
    PROJECTS ||--o{ MEETINGS : "görüşme içerir"
    PROJECTS ||--o{ FEEDBACK : "geri bildirim alır"
    USERS ||--o{ FEEDBACK : "danışman olarak yazar"
    USERS ||--o{ NOTIFICATIONS : "bildirim alır"
    PROJECTS o|--o{ NOTIFICATIONS : "proje hedefi"
    MEETINGS o|--o{ NOTIFICATIONS : "görüşme hedefi"
    FEEDBACK o|--o{ NOTIFICATIONS : "geri bildirim hedefi"
```

| Tablo | Alanlar ve kısıtlar |
|---|---|
| `users` | `id` (PK), `full_name`, `email` (normalize edilmiş ve benzersiz), `password_hash`, `role` (`student`, `advisor`), `created_at`, `updated_at`. |
| `projects` | `id` (otomatik artan, işaretsiz `INT`, PK), `student_id` ve `advisor_id` (işaretsiz `INT`, `users.id`), sabit üretilen `student_role` ve `advisor_role`, `title` (`VARCHAR(200)`), `description` (`TEXT`, en çok 5000 karakter), `type` (`VARCHAR(32)`, açıkça seçilen `thesis` veya `graduation_project`), `status` (`VARCHAR(32)`, `pending`, `active`, `rejected`, `completed`, varsayılan `pending`), `progress` (işaretsiz `TINYINT`, 0–100, varsayılan 0), `revision` (işaretsiz `INT`, varsayılan 1), `decision_note` (`VARCHAR(2000)`, isteğe bağlı), `created_at` ve `updated_at` (`DATETIME`). Karar notu dışındaki alanlar `NULL` kabul etmez. Katılımcı kimlikleri farklı olmalıdır. |
| `project_submissions` | `student_id` (`users.id`) ve `operation_key` (`CHAR(32)`) bileşik PK, `request_hash` (SHA-256, `CHAR(64)`), `project_id` (işaretsiz `INT`). İlk proje silinse bile işlem anahtarı ve proje kimliği kalır. |
| `meetings` | `id` (işaretsiz `INT`, PK), `project_id` → `projects.id` (`RESTRICT`), `starts_at`, `ends_at`, `created_at`, `updated_at` (UTC `DATETIME(3)`), `status` (kesin kodlu `VARCHAR(16)`, varsayılan `pending`), `request_note`, `decision_note`, `outcome` (isteğe bağlı `TEXT`, ilgili son durumda gerekçe veya sonuç zorunlu), eski kayıtlar için `NULL` olabilen ve proje içinde benzersiz `request_key` (`CHAR(32)`). Başlangıç bitişten öncedir. Katılımcılar projeden okunur. |
| `feedback` | `id` (işaretsiz `INT`, PK), `project_id` ve `advisor_id` → `projects(id, advisor_id)`, `advisor_id` → `users.id`, `body` (UTF-8 `TEXT`, zorunlu), `created_at` (UTC `DATETIME(3)`, zorunlu), eski kayıtlar için `NULL` olabilen `request_key` (ASCII `CHAR(32)`, proje içinde benzersiz). Yazar kimliği oturumdan alınır. |
| `notifications` | `id` (işaretsiz `INT`, PK), `recipient_id` → `users.id`, izinli olay `type` değeri, isteğe bağlı `project_id`, `meeting_id`, `feedback_id`, UTC `created_at`, isteğe bağlı `read_at`. Alıcı geçmişi ve okuma durumu ayrı indekslerle sorgulanır. |

- InnoDB ve `utf8mb4` kullanılır. `users(id, role)` benzersiz anahtarına bağlanan iki bileşik FK, proje katılımcılarının kimliğini ve rollerini denetler. Saklanan üretilmiş sütunlar öğrenci ve danışman için sabit rolü sağlar. `RESTRICT`, projeye bağlı kullanıcının silinmesini, kimliğinin ve rolünün değiştirilmesini engeller. Aynı veri kuralları etkin yabancı anahtar denetimleriyle tüm SQL yazımlarına uygulanır. Proje silme yalnız görüşme ve geri bildirim geçmişi oluşmamış bekleyen veya reddedilmiş projeler için açılır. [MySQL 8.4 FK kısıtları](https://dev.mysql.com/doc/refman/8.4/en/create-table-foreign-keys.html) · [Üretilen sütunlar](https://dev.mysql.com/doc/refman/8.4/en/create-table-generated-columns.html)
- Uygulama içi atamalar proje servisinden geçer. Servis kısmi yeniden atamada proje satırını kilitler ve değişen kimliği mevcut eşle birlikte değerlendirir. Kullanıcı satırlarını artan kimlik sırasıyla paylaşımlı kilitler ve aynı transaction'da yazar. Doğrudan model güncellemesinde SQL kısıtları oluşan tam satırı denetler. Proje yanıtları açık bir alan listesi kullanır. Katılımcılar `id`, `fullName` ve `role` ile sınırlıdır. [Sequelize ilişkileri](https://sequelize.org/docs/v6/core-concepts/assocs/) · [Sequelize transaction'ları](https://sequelize.org/docs/v6/other-topics/transactions/)
- Tür ve durum için `utf8mb4_0900_bin` karşılaştırmalı `VARCHAR` ve izin listeli `CHECK` kullanılır. Türün varsayılanı yoktur. API ve model, başlık, açıklama ve karar notunda görünür içerik arar. Bu kural yeni kayıtlara ve değiştirilen alanlara uygulanır. Model ilerlemede sayısal tam sayı ister. Ham SQL kesirli girdiyi `TINYINT` biçimine yuvarlayabilir ve `CHECK` saklanan değerin aralığını denetler. [MySQL karakter karşılaştırmaları](https://dev.mysql.com/doc/refman/8.4/en/charset-binary-collations.html) · [MySQL yuvarlama](https://dev.mysql.com/doc/refman/8.4/en/precision-math-rounding.html)
- Başlangıç indeksleri `users(email)` için unique, `projects(student_id, status)`, `projects(advisor_id, status)`, `meetings(project_id, status, starts_at)` ve `feedback(project_id, created_at, id)` için bileşik indekslerdir. Sorgu planı gerçek liste ve çakışma sorgularında kontrol edilir.
- Proje geçişleri ve alt kayıt yazımları önce ilgili proje satırını kilitler. Görüşme yazımları aynı transaction içinde katılımcı kullanıcı satırlarını artan kimlik sırasıyla kilitler. Onay çakışma kontrolü bu kilitler alındıktan sonra `READ COMMITTED` görünümünde yapılır. Böylece farklı projelerden gelen eşzamanlı onaylar da ortak katılımcı üzerinden sıraya girer. Başarısız işlem geri alınır. Doğrudan veya çok satırlı yazımlar farklı kilit sırası izleyebilir. Gelecekteki birden çok yazımlı işlemlerde deadlock durumunda tüm transaction için sınırlı yeniden deneme değerlendirilecek. [MySQL transaction izolasyonu](https://dev.mysql.com/doc/refman/8.4/en/innodb-transaction-isolation-levels.html) · [MySQL deadlock yönetimi](https://dev.mysql.com/doc/refman/8.4/en/innodb-deadlocks-handling.html)
- Proje API'si öğrenci kimliğini oturumdan alır. Her kaynak sorgusu atanmış öğrenci veya danışmanın kapsamını uygular. Yazım sırasında proje satırı kilitlenir, sahiplik ve durum aynı transaction'da doğrulanır. İçerik veya katılımcı değişikliği ve her yeniden gönderim `revision` değerini aynı yazımda artırır. Onay ve ret, incelenen `expectedRevision` değerini aynı kilit altında karşılaştırır. Açık görüşmeler proje tamamlamayı engeller. Görüşme veya geri bildirim geçmişi proje silmeyi ve katılımcı değiştirmeyi engeller. Denetimler proje kilidi altında çalışır.
- Geri bildirim yazımı, proje kilidinden sonra katılımcıları artan kimlik sırasıyla paylaşım kilidine alır. Bileşik yabancı anahtar, geri bildirim yazarının projenin atanmış danışmanı olduğunu doğrular ve danışman değişikliğini engeller. Öğrenci değişikliğini proje servisi engeller. Geri bildirim geçmişi projeyi geçerli şekilde tamamlamaya engel oluşturmaz. Boş tabloda migration geri alınabilir. Geri bildirim varsa tablo kilidi altındaki geri alma işlemi şema ve metadata değişikliğinden önce reddedilir. [MySQL 8.4 yabancı anahtarlar](https://dev.mysql.com/doc/refman/8.4/en/create-table-foreign-keys.html) · [InnoDB kilitleri](https://dev.mysql.com/doc/refman/8.4/en/innodb-locks-set.html)
- Geri bildirim görünürlüğünü servis ve model aynı Node.js kuralıyla denetler. MySQL 8.4 `utf8mb4 TEXT`, `NOT NULL` ve pozitif bayt uzunluğu kısıtlarını uygular. Bu ayrım yeni Unicode karakterlerinin MySQL'in Unicode sınıflandırmasına takılmasını önler. Migration metadata kaydından önce kesilirse mevcut tablo ve üst indeks doğrulanır. Uyumsuzlukta veri veya şema değiştirilmeden işlem kesilir. [MySQL TEXT alanları](https://dev.mysql.com/doc/refman/8.4/en/blob.html) · [SHOW CREATE TABLE](https://dev.mysql.com/doc/refman/8.4/en/show-create-table.html)
- `meetings` migration'ı tek InnoDB DDL işlemiyle tabloyu, zaman ve durum `CHECK` kısıtlarını ve yabancı anahtarı ekler. Geri alma, MySQL oturum kilidi altında tablo boşsa çalışır. Kayıt varsa görüşmeleri ve migration bilgisini korur. Çakışma ve geçiş kuralları servis üzerinden yapılan yazımlarda uygulanır. [MySQL tarih alanları](https://dev.mysql.com/doc/refman/8.4/en/datetime.html) · [MySQL CHECK kısıtları](https://dev.mysql.com/doc/refman/8.4/en/create-table-check-constraints.html)
- Anahtarlı `POST /projects` istekleri katılımcıları artan kimlik sırasıyla paylaşımlı kilitler ve ardından `project_submissions` tablosuna yazar. Böylece yabancı anahtar denetimi sırasında öğrenci satırına alınan kilit bu sırayı bozmaz. InnoDB aynı öğrenci ve işlem anahtarı için yazımları sıraya alır. Anahtar kaydı, proje ve aralarındaki bağ aynı transaction'da tamamlanır. Başarısız yazım anahtarı da geri alır. Anahtar geçmişi bulunan tabloda geri alma durur. [InnoDB yazma kilitleri](https://dev.mysql.com/doc/refman/8.4/en/innodb-locks-set.html)
- Uygulama başlarken bekleyen migration'lar kayıt tablosuna göre uygulanır. İlk proje migration'ı tabloyu kurar. İleri bütünlük migration'ı kullanıcı indeksini ve proje tablosu değişikliğini ayrı DDL adımlarıyla uygular. Uyumsuz eski satır proje tablosunun değişikliğini durdurur. Kesintiden sonra gerçek şema ve `SequelizeMeta` karşılaştırılır. Revizyon migration'ı mevcut satırlara başlangıç değeri `1` olan bir sütun ekler. Geri alma boş `projects` tablosunda yapılabilir. Boşluk kontrolü ve sütun kaldırma aynı MySQL oturumundaki yazma kilidi altında yürür. Proje kaydı varsa işlem DDL'den önce durur. Canlı ve veri içeren kurulumlar ileri migration ile güncellenir. İlk proje migration'ının geri alınması `projects` tablosunu kaldırır. Geri alma yolları yalnız geçici MySQL volume'unda sınanır. [Yükseltme adımları](README.md#mevcut-veritabanını-yükseltme) · [MySQL tablo kilitleri](https://dev.mysql.com/doc/refman/8.4/en/lock-tables.html)

## 4. REST API

Tüm yollar `/api` önekini kullanır. Yol kimlikleri pozitif tam sayıdır. Başarılı JSON yanıtı `{ data }` yapısındadır. Sayfalı listeler ayrıca `meta` içinde `page`, `pageSize` ve `total` döndürür. Hata yanıtı `{ error: { code, message, details? } }` yapısındadır. HTTP 204 yanıtlarının gövdesi boştur.

| Metot | Yol | Yetki ve davranış | Başarı |
|---|---|---|---|
| GET | `/health` | Sağlık kontrolü, veri tabanı bağlantısı hazır olduğunda cevap verir. | 200 |
| POST | `/auth/register` | Herkese açık öğrenci kaydı. | 201 |
| POST | `/auth/login` | İki rol için ortak giriş ve oturum çerezi. | 200 |
| GET | `/auth/me` | Oturumdaki kullanıcının kimliği ve rolü. | 200 |
| POST | `/auth/logout` | Oturum çerezini temizler, tekrar çağrılabilir. | 204 |
| GET | `/dashboard` | Oturum kapsamındaki proje toplamları, etkin projeler, rolün başvuru kuyruğu, yaklaşan onaylı görüşmeler, bekleyen talepler ve son geri bildirimler. Danışman benzersiz öğrenci sayısını da görür. | 200, 400, 401, 403, 500 |
| GET | `/advisors` | Öğrenci için danışman dizini. Kimlik ve görünen ad döner. | 200 |
| GET | `/students` | Danışmanın kendi etkin ve tamamlanmış projelerinden türetilen tekil öğrenci listesi. | 200 |
| GET | `/projects` | Öğrencinin kendi projeleri veya danışmana yönlendirilmiş projeler. Arama, filtre, sayfalama. | 200 |
| POST | `/projects` | Öğrenci geçerli danışmana yeni proje talebi açar. Aynı öğrenci, `Idempotency-Key` ve içerik tekrar kullanıldığında mevcut proje döner. | 201 |
| GET | `/projects/:projectId` | Yalnız projedeki öğrenci veya danışman. | 200 |
| PATCH | `/projects/:projectId` | Öğrenci kendi bekleyen ve reddedilen projesini düzenler. Reddedilen talebi yeniden gönderme eylemi de bu uçtan yapılır. | 200 |
| DELETE | `/projects/:projectId` | Öğrenci kendi uygun durumdaki projesini gövdesiz istekle siler. | 204 |
| PATCH | `/projects/:projectId/tracking` | Atanmış danışman proje kararı, ilerleme veya tamamlama işlemini yapar. Onay ve ret için `expectedRevision` gerekir. | 200 |
| GET | `/projects/:projectId/feedback` | Projedeki öğrenci veya danışman. `page` ve `pageSize` ile sayfalama. | 200 |
| POST | `/projects/:projectId/feedback` | Atanmış danışman etkin projeye `Idempotency-Key` ile geri bildirim yazar. | 201 |
| GET | `/meetings` | Öğrenci kendi projelerindeki, danışman kendisine atanan projelerdeki görüşmeleri listeler. İsteğe bağlı `projectId`, `status`, `page` ve `pageSize`. | 200 |
| POST | `/projects/:projectId/meetings` | Öğrenci kendi etkin projesi için görüşme ister. Talep için proje kapsamında `Idempotency-Key` zorunludur. | 201 |
| PATCH | `/meetings/:meetingId/status` | İlgili danışman `approve`, `reject`, `cancel` veya `complete` komutu gönderir. Öğrenci kurala göre `cancel` gönderir. | 200 |
| GET | `/notifications` | Kullanıcının kendi geçmişi. Filtreli toplam, genel okunmamış toplam ve `includePreview=1` ile isteğe bağlı önizleme aynı anlık görüntüden döner. | 200 |
| GET | `/notifications/unread-count` | Kullanıcının kendi okunmamış bildirim sayısı. | 200 |
| PATCH | `/notifications/:notificationId/read` | Kendi bildirimini okundu olarak işaretler. İlk okunma zamanını korur. | 204 |
| PATCH | `/notifications/read-all` | Kullanıcının okunmamış bildirimlerini günceller ve etkilenen sayıyı döndürür. | 200 |

Bildirimler ilgili akademik işlemle aynı transaction'da yazılır. Anahtarlı tekrarlar, reddedilen işlemler ve değişmeyen ilerleme bildirim üretmez. Hedef silinirse yabancı anahtar `NULL` olur ve geçmiş kalır. Liste, hedef bilgisi vermeden önce mevcut proje sahipliğini denetler. Toplu okuma alıcı üzerinden yeni bildirim yazımıyla sıralanır. [Bildirim API sözleşmesi](README.md#bildirim-apisi)

Geri bildirim API'si kalıcı `Idempotency-Key` kullanır. Proje kilidi altında önce atanmış danışman, ardından kayıtlı anahtar kontrol edilir. Aynı anahtar ve metin mevcut sonucu döndürür. Farklı metin `409 FEEDBACK_REQUEST_CONFLICT` alır. İlk yazım etkin proje gerektirir. Sonucu kayıtlı bir işlemin tekrarı, danışman erişimi sürüyorsa tamamlandıktan sonra da sonucu döndürür. Ayrı anahtarlar aynı metni taşıyabilir. Proje ve danışman kapsamı, yazar eşleşmesini sabitleyen FK ve `(project_id, request_key)` benzersiz indeksiyle korunur. Liste `createdAt DESC, id DESC` sırası, varsayılan 10 ve en çok 50 kayıtla sayfalanır. [Geri bildirim API sözleşmesi](README.md#geri-bildirim-apisi)

Ana listede `q` ile başlık araması, `type` ve `status` ile birleştirilebilir filtreleme, `page` ve `pageSize` ile sayfalama kullanılır. Varsayılan sayfa boyutu 10, üst sınır 50'dir. Sıra `created_at DESC, id DESC` olur. `total`, rol kapsamı, arama ve filtre uygulanmış kayıt sayısıdır. Arama dizisi, sorgu değerleri ve sıralama sunucuda denetlenir.

Başlık araması, bağlanan sorgu değeriyle düz alt dize eşleşmesi yapar. Liste ve toplam, `REPEATABLE READ` transaction'ında aynı MySQL görünümünden okunur. Danışman dizini mevcut `advisor` hesaplarını, öğrenci dizini danışmana atanmış `active` veya `completed` projelerdeki tekil öğrencileri döndürür. Yeniden gönderim ve danışman takibindeki eylemler gövdede `action` ile belirtilir. `approve` için karar notu isteğe bağlı, `reject` için zorunludur. [İstek ve yanıt sözleşmesi](README.md#proje-ve-danışman-apisi) · [MySQL transaction izolasyonu](https://dev.mysql.com/doc/refman/8.4/en/innodb-transaction-isolation-levels.html)

Görüşmeler `starts_at DESC, id DESC` sırasındadır. Sayfa varsayılanları 1 ve 10, sayfa boyutu üst sınırı 50'dir. Liste ve toplam, `REPEATABLE READ` işleminde aynı proje sahipliği ve filtre koşullarını kullanır. Yetki dışındaki ve bulunmayan `projectId` filtreleri `200` ve boş liste döndürür. Zamanlar ISO 8601 UTC olarak serileştirilir. Proje özeti `id` ve `title` içerir. [Görüşme listeleme sözleşmesi](README.md#görüşme-listeleme-apisi)

Yeni talep anahtarı görüşme satırında saklanır. Proje kilidi altında aynı anahtarın önceki sonucu aranır. Aynı UTC zamanları ve notla tekrar, görüşmenin güncel durumunu döndürür. Farklı içerik `409 MEETING_REQUEST_CONFLICT` alır. Benzersiz indeks aynı anahtarın aynı projede iki kayıt açmasını önler. Yeni migration mevcut görüşmelerin anahtarını `NULL` bırakır ve kayıtlı anahtar varsa geri almaya izin vermez. Durum komutları ve zorunlu alanları mevcut servis kurallarını izler. [Görüşme yazma sözleşmesi](README.md#görüşme-yazma-apisi)

| Kod | Kullanım |
|---|---|
| 400 | Geçersiz JSON, kimlik, sorgu, gövde veya alan değeri. |
| 401 | Hatalı giriş ya da korumalı uçta eksik, geçersiz veya süresi geçmiş oturum. |
| 403 | İşlemi yapamayan rol veya yazma isteğinde geçersiz tarayıcı kaynağı. |
| 404 | Kayıt yok ya da kimlikle erişilen kaynak mevcut kullanıcının kapsamı dışında. |
| 409 | Yinelenen e-posta, eski proje revizyonuna verilmiş karar, farklı içerikle tekrarlanan başvuru anahtarı, geçersiz durum geçişi, açık görüşme varken proje tamamlama, görüşme geçmişi varken proje silme veya saat çakışması. |
| 410 | Başvuru anahtarına bağlı eski proje silinmiş veya erişim kapsamından çıkmış. |
| 413 | İstek gövdesinin ilgili uç için belirlenen boyut sınırını aşması. |
| 415 | Desteklenmeyen gövde kodlaması veya karakter kümesi. DELETE, sıkıştırılmış gövdeyi boyut denetiminden önce reddeder. |
| 429 | Kimlik doğrulama deneme sınırı aşıldı. |
| 500 / 503 | Beklenmeyen sunucu hatası / sağlık kontrolünde servis henüz hazır değil. |

## 5. Ekranlar ve kullanıcı deneyimi

| Ekran | Rota | Kullanıcı akışı |
|---|---|---|
| Giriş ve öğrenci kaydı | `/login`, `/register` | Etiketli form, alan hataları, parola görünürlüğü ve başarılı girişte role uygun panel. Kayıt tamamlandığında giriş ekranı açılır. |
| Kişisel panel | `/dashboard`, `/dashboard/student`, `/dashboard/advisor` | Role göre işlem kuyruğu, proje toplamları ve ilerleme, İstanbul saatine göre görüşme ajandası ve son geri bildirimler. |
| Proje listesi | `/projects` | Arama, durum ve tür filtreleri, sayfa kontrolleri, yeni proje bağlantısı. Filtreler adres çubuğuna yansır. |
| Proje detayı | `/projects/:projectId` | Durum, ilerleme, katılımcılar, karar gerekçesi ve yetkiye uygun işlemler. Görüşme geçmişine, geri bildirim günlüğüne ve etkin öğrenci projesinden görüşme talebine bağlantı. |
| Geri bildirim günlüğü | `/projects/:projectId/feedback` | Öğrenci ve danışman için yazarlı, tarihli ve sayfalı geçmiş. Etkin projede danışman önizlemesi ve doğrulanmış anahtarla gönderim. |
| Proje ekleme ve düzenleme | `/projects/new`, `/projects/:projectId/edit` | Öğrenci için danışman seçimi ve alan doğrulaması. Uygun projeyi silmede onay adımı. |
| Danışman ve öğrenci dizinleri | `/advisors`, `/students` | Öğrenci atanabilir danışmanları, danışman kendi etkin ve tamamlanmış projelerindeki öğrencileri görür. |
| Görüşmeler | `/meetings` | Haftalık takvim, mobil ajanda, proje ve durum filtreli sayfalı geçmiş. Ayrıntıda onay, ret, iptal ve sonuç işlemleri. |
| Görüşme talebi | `/meetings/new` | Öğrenci için etkin proje, İstanbul saatiyle başlangıç ve bitiş ve isteğe bağlı not. Belirsiz yanıtta aynı anahtar ve içerikle güvenli tekrar. |
| Bildirimler | `/notifications` | Ortak başlık çanı, son dört bildirim ve filtreli geçmiş. Okuma işlemi sonrası sayaç ile açık listeler sunucudan güncellenir. |

React Context oturumu ilk açılışta, girişten sonra ve doğrulanmış panel aktifken `GET /api/auth/me` üzerinden kontrol eder. Geçici ağ veya sunucu hatasında, bağlantı geri geldiğinde en fazla bir kontrol başlatılır. Çıkış bekleyen kontrolü iptal eder. React Router doğrulanmış role göre ekranı açar. `401` oturumun kaybı olarak işlenir. `403` ve bağlantı sorunları ayrı hata durumlarıdır. Korumalı API uçlarının yetki kararı sunucuda kalır. Metinler Türkçedir ve ikinci dil temel gereksinimler tamamlandıktan sonra ele alınır.

Çalışma alanı Meridyen tasarımını ve yerel Inter ile Manrope yazı tiplerini kullanır. Proje listesi karşılaştırılabilir sütunlar, detay ekranı metin ve takip alanı kullanır. Dar ekranlarda tablo okunabilir satırlara dönüşür. Form etiketleri, alana bağlanan hatalar, klavye odağı ve semantik gezinme kullanılır.

Liste filtreleri ve sayfa bilgisi URL'ye yazılır. Önceki okuma istekleri gezinmede iptal edilir. Arama ve filtre gönderiminde odak mevcut kontrolde kalır. Sayfa değişiminde sonuç başlığına geçer. Form alanlarının kenarlıkları komşu zeminlere karşı en az 3:1 kontrast sağlar. Proje oluşturmanın sonucu belirsizse aynı gönderim anahtarı kullanılır. Düzenleme formu durum çakışmasında güncel bilgileri getirip açık taslağı korur. Danışman kararında görülen `revision` değeri `expectedRevision` olarak gönderilir. Revizyon çakışmasında detay yenilenir ve kullanıcıdan yeni karar alınır. Silme, yeniden gönderme ve tamamlama için onay diyaloğu kullanılır. [WCAG 2.2 metin dışı kontrast](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html)

## 6. Güvenlik

- Açık kayıt yalnız öğrenci oluşturur. Gövdedeki `role` gibi tanımsız alanlar 400 ile reddedilir. Danışman, örneğin `docker compose exec app npm run advisor:create` ile çalıştırılacak operatör komutuyla açılır. Komut parolayı görüntülemeden okur, bcrypt ile hashler ve mevcut kullanıcıyı kendiliğinden değiştirmez.
- Bcrypt maliyet faktörü için başlangıç değeri 12'dir. Parola girdi sınırı bcrypt'in 72 UTF-8 bayt sınırına uyar. Yeni öğrenci ve danışman parolalarında CR ve LF reddedilir. Mevcut hesapların API giriş doğrulaması korunur. Girişte geçersiz e-posta ve parola için aynı hata döndürülür. IP başına giriş denemesi sınırı, e-posta ile IP birleşimine göre ek sınır ve kayıt uç noktası için ayrı hız sınırı uygulanır. Proxy güveni dağıtım adresine göre açıkça yapılandırılır.
- JWT yaklaşık 30 dakika geçerlidir. İmza algoritması, veren ve hedef açıkça doğrulanır. Token kullanıcı kimliğini taşır. Rol ve kaynak kapsamı her korumalı istekte sunucudan kontrol edilir. Tarayıcı JWT'yi `HttpOnly`, `SameSite=Lax` ve HTTPS'te `Secure` çerezde taşır. API, veri değiştiren tarayıcı isteklerinde `Origin` başlığını yapılandırılmış uygulama adresiyle bire bir karşılaştırır. Çıkış çerezi siler. HTTPS dışında çerez ve Helmet ayarlarının gevşetilmesi yerel HTTP çalıştırmasıyla sınırlıdır.
- Gövde, parametre ve sorgu şemaları izin verilen alanları, türleri ve boyut sınırlarını tanımlar. Veriler ORM üzerinden geçirilir ve sorgu metnine kullanıcı girdisi eklenmez. Ekranlar kullanıcı içeriğini React metni olarak gösterir. Helmet ve CSP kullanılır. API hata yanıtlarında seçili alanlar döner ve günlüklerde parola, çerez ve token tutulmaz. [Express güvenlik rehberi](https://expressjs.com/en/advanced/best-practice-security/)
- JWT imza anahtarı ve veritabanı parolaları ortam değişkenlerinden alınır. Eksik gerekli yapılandırma başlangıçta anlaşılır hata ile durdurulur. Gizlisiz `.env.example` sürümlenir. Gerçek `.env` Git ve Docker derleme bağlamı dışında tutulur.

## 7. Docker ve migration

- `compose.yaml` içinde `app` ve `db` servisleri yer alır. Çok aşamalı Docker derlemesi React çıktısını üretir ve Express ile aynı çalışma imajına alır. `app` dahili ağda MySQL'e `db:3306` üzerinden, yalnız proje şemasına yetkili kök dışı hesapla bağlanır. Yerel Compose kurulumunda uygulama portu localhost'a bağlanır. MySQL portu iç ağda kalır.
- MySQL verisi adlandırılmış bir volume'da kalır. DB healthcheck yetkili bağlantıyla basit sorgu çalıştırır. `app`, `service_healthy` koşuluyla başlar, çalışma imajındaki Sequelize CLI ile bekleyen migration'ları tek uygulama kopyasının başlangıcında uygular ve başarıdan sonra HTTP dinleyicisini açar. Uygulama healthcheck'i `/api/health` üzerinden DB erişimini sınar. [Docker Compose başlangıç sırası](https://docs.docker.com/compose/how-tos/startup-order)
- Yerel `.env` kurulumu bir defa yapıldıktan sonra çalıştırma `docker compose up --build` ile olur. Boş volume ile kurulum, iki servisin sağlığı, migration tekrarı, tarayıcıdan giriş ve aynı volume ile servisler yeniden oluşturulduğunda verinin kalması doğrulanır.
- GitHub Actions CI, `main` dalına yapılan push işlemlerinde ve bu dalı hedefleyen pull request'lerde Ubuntu 24.04 üzerinde çalışır. Bir iş Node.js 26.x ve paket kilitleriyle otomatik testleri ve üretim derlemesini çalıştırır. Diğer iş ayrı Compose projesinde imajı derler ve servis sağlığını kontrol eder. Proje kısıtları, migration döngüsü ve kimlik API'si gerçek MySQL'de sınanır. Test parolaları ve JWT anahtarı her çalıştırmada rastgele üretilir. İş akışının depo erişimi salt okunurdur.

## 8. Gereksinim takibi ve kabul kriterleri

| Değerlendirme | Doğrulanabilir kabul kriteri | Durum |
|---|---|---|
| Ön yüz ve kullanılabilirlik (15) | Giriş, proje listesi, proje detayı ve proje ekleme/düzenleme ekranları rol senaryolarıyla çalışır. Semantik HTML, klavye ve üç ekran boyutu kontrol edilir. En az birden fazla sayfalık test verisinde arama, tür ve durum filtreleri beraber çalışır. Sayfa geçişinde kayıt veya sıra kaybı olmaz. | Giriş, kayıt, paneller, proje listesi, form, detay ve dizin akışları Chrome'da doğrulandı. Filtreler ve sayfa geçişi 12 test projesiyle sınandı. 360, 768 ve 1440 pikselde ekranlar incelendi. |
| REST API (15) | En az 8 çalışan uç dokümante edilir. Supertest, GET, POST, PATCH ve DELETE ile 200, 201, 204, 400, 401, 403 ve 404 yanıtlarını doğrular. 204 gövdesi boştur. Uygulanmış 409 ve 429 durumları da sınanır. | Sağlık, kimlik, genel bakış, proje, dizin, görüşme, geri bildirim ve bildirim dahil 23 işlem mevcut. Bildirim uçları Supertest ve izole Compose ortamında gerçek HTTP ile doğrulandı. |
| Veritabanı ve ilişkiler (15) | Temiz MySQL şemasında migration ile en az 3 ilişkili tablo oluşur. FK ihlali ve yinelenen e-posta veri tabanında reddedilir. Projenin öğrenci, danışman, görüşme ve geri bildirim ilişkileri geçerli kayıtlarla doğrulanır. | Altı ilişkili uygulama tablosu ve `SequelizeMeta` temiz kurulumda doğrulandı. On migration uygulandı. Önceki izole MySQL testlerinde FK, benzersizlik ve geçiş kısıtları sınandı. |
| Kimlik ve yetkilendirme (10) | Öğrenci kayıt olup giriş yapar. Operatörün açtığı danışman hesabı giriş yapar. Açık kayıtta danışman isteği reddedilir. Parola bcrypt hash biçiminde saklanır. Oturum olmadan 401, yanlış rolle 403, başka kullanıcıya ait ayrıntıda 404 alınır. | Kayıt, iki rolle giriş, bcrypt, JWT oturumu, rol denetimi ve proje kapsamı doğrulandı. Görüşme listeleme ve yazma uçlarında rol ve proje sahipliği HTTP üzerinden sınandı. |
| Güvenlik (10) | İstek şemaları geçersiz alanları reddeder. ORM sorguları girdiyi veri olarak işler. Kullanıcı metni arayüzde HTML çalıştırmadan görüntülenir. Geçersiz Origin 403, giriş sınırı 429 verir. Çerez ve güvenlik başlıkları incelenir. Git ve teslim içeriği gizli değerler için kontrol edilir. | Kimlik ve proje API'lerinde girdi, Origin ve oturum kapsamı doğrulandı. Proje yanıtlarının alan listeleri ve bağlı arama değerleri gerçek MySQL'de sınandı. Teslim hazırlığında Git geçmişi ve aday dosyalarda yaygın gizli bilgi kalıpları ve yerel gizli değer eşleşmeleri aranarak kontrol edildi. Takipteki güvenlik sınırlamaları korunuyor. |
| Docker Compose (10) | İlk yerel ortam ayarından sonra boş volume ile `docker compose up --build` hem uygulamayı hem MySQL'i çalıştırır. Sağlık kontrolleri geçer, migration uygulanır, oturum açılır ve yeniden oluşturma sonrası veri korunur. | 23 Aralık'ta temiz main kopyasında ayrı Compose projesi ve boş volume kullanıldı. İki servis sağlıklı, sağlık ucu HTTP 200, on migration ve iki rolün gerçek tarayıcı akışı başarılı. |
| Jest testleri (10) | En az beş anlamlı test çalıştırılıp sonuçları raporlanır. Kapsam kayıt ve rol yükseltme engeli, hatalı oturum, kaynak sahipliği, ana liste, proje durum geçişi, FK ve eşzamanlı görüşme onayını içerir. | 23 Aralık'ta 300 backend Jest/Supertest ve 54 frontend Node.js testi, toplam 354/354 başarılı. Üretim derlemesi de geçti. |
| Git geçmişi (10) | `.gitignore` bulunur. En az dört farklı haftada en az 20 gerçek ve anlamlı commit, açıklayıcı mesaj ve tarihler üzerinden incelenir. Bağımlılık, derleme çıktısı ve gerçek ortam dosyaları izlenen dosya listesinde yer almaz. | 23 Aralık'ta main üzerinde 21 commit ve dört ISO takvim haftası (49, 50, 51, 52) doğrulandı. Commit dağılımı 6, 12, 1, 2. Gereksiz dosya veya gerçek ortam yapılandırması Git kapsamında görülmedi. |
| README ve teslim (5) | README'de çalışan kurulum ve test adımları, teknoloji listesi, öğrenci ve danışman için örnek hesap bilgileri ve yerel parola belirleme yöntemi, gerçek uygulamadan 3–5 görüntü ve dürüst yapay zekâ açıklaması bulunur. Teslim arşivi ve ADYS koşulları denetlenir. | README tamamlandı ve beş gerçek Chrome görüntüsü göreli bağlantılarla eklendi. Teslim betiği proje dışında hazırlandı. Mevcut main ile ayrı deneme ZIP'i açılarak 21 commit ve Git nesneleri doğrulandı. Nihai commit, nihai ZIP ve ADYS yüklemesi bekliyor. |

Sağlık ve kimlik doğrulama Jest/Supertest testleri bağlantı ve model taklidi kullanır. Proje ve görüşme modellerinin alan kuralları bağlantı açmadan Jest ile sınanır. Gerçek kimlik doğrulama, proje ilişkileri, görüşme iş kuralları ve migration testleri ayrı Compose projesindeki MySQL şemasında çalışır. Test başlangıcı test ortamını ve şema adını doğrular. Paralel onay testleri ortak öğrenci ve ortak danışman için ayrı ayrı iki servis işlemi başlatır. Bir işlem başarılı olur, diğeri `MEETING_TIME_CONFLICT` ile reddedilir. Bitişik saatler, ortak katılımcısı olmayan görüşmeler ve proje tamamlama ile talep oluşturmanın çakışması da sınanır.

## 9. Geliştirme ve teslim takvimi

Yaklaşık 21 gün için hedef, her gün en az bir anlamlı geliştirme ve toplam 30–40 gerçek commit. Akademik minimum 20 anlamlı commit ve dört farklı haftadır. Commit ve push açık talimatla yapılır.

| Tarih (2026) | Hedef ve doğrulama |
|---|---|
| 5–6 Aralık | Teknik plan ve başlangıç belgeleri. Sonraki talimatla frontend/backend iskeleti, ilk kullanıcı migration'ı, sağlık ucu ve Compose açılış doğrulaması. |
| 7–10 Aralık | Kayıt, giriş, operatör komutu, oturum bağlamı ve korumalı rotalar. İki rolün giriş akışı ve rol sınırları. |
| 11–14 Aralık | Danışman seçimi, proje CRUD ve karar akışı, ana liste ve ilk rol panelleri. |
| 15–19 Aralık | Görüşme ve geri bildirim akışları, panel özetleri, MySQL transaction ve çakışma testleri. |
| 20–23 Aralık | Erişilebilirlik, mobil düzen, güvenlik, Docker temiz kurulum, kalıcılık ve regresyon kontrolleri. |
| 24–25 Aralık | Gerçek ekran görüntüleri, README, git geçmişi ve ZIP kontrolü. ADYS'de ilan edilen takvime göre teslim. |

5–25 Aralık aralığı ISO takvimine göre 49, 50, 51 ve 52. haftalara değiyor. Bu plan, 5–6 Aralık'ta gerçek geliştirme çalışmasının commit edilmesine ve hocanın haftaları takvim haftası olarak saymasına bağlı. Yorum farklıysa 21 günlük süre ve dört hafta şartı birlikte karşılanamayabilir. Dersin hafta yorumu ve kesin son teslim tarihi erkenden teyit edilmeli.

Teslim adı `OgrenciNo_AdSoyad_BMB315.zip`. Paket, kaynak kodu, çalışır `.git` klasörünü, README ve ekran görüntülerini, migration dosyalarını ve gerekli kaynak yapılandırmalarını içerir. `node_modules`, `bin`, `obj`, `dist`, `build`, DLL, EXE, bağımlılık klasörleri, diğer paketlenmiş dosyalar, gerçek `.env`, parola ve büyük medya dosyaları çıkarılır. Arşiv açıldıktan sonra içeriği, Git geçmişi ve çalıştırma yönergesi denetlenir. Teslim yalnız ADYS üzerinden ve ilan edilen son tarihten önce yapılır.

## 10. Riskler ve ilerleme

| Risk | Önlem |
|---|---|
| Hafta hesabı veya ADYS tarihi belirsiz. | Ders duyurusunu ve hafta yorumunu erken teyit et. Dört haftaya gerçek çalışma yay ve commit tarihlerini koru. |
| Windows'ta `npm.ps1` yerel çalıştırma ilkesiyle engellenebiliyor. | Sistem ayarlarını koruyarak PowerShell'de `npm.cmd` kullan. Derlemeyi Windows ve Linux konteynerinde doğrula. |
| Yeni Node LTS ile yerel modül veya imaj uyumsuzluğu. | `mysql2` bağlantısı, Vite derlemesi ve bcrypt hashleme Node.js 26.14.0 ile doğrulandı. |
| Backend üretim bağımlılıklarında yedi orta düzey npm denetim bulgusu. | Görev 007 üretim denetiminde backend için yedi, frontend için sıfır bulgu görüldü. Görev 006'da geliştirme bağımlılıklarıyla birlikte backend toplamı 23 orta düzey bulguydu. Uyumlu üst paket sürümlerini izle. |
| Açık bir MySQL bağlantısında sorgunun yanıtsız kalması. | Bağlantı ve havuz bekleme sınırları mevcut. Sağlık sorgusunun yürütme süresi sınırı ayrı takip konusu. |
| Proje listeleme sorgusunda `filesort` ve gereksiz JOIN maliyeti. | Listeleme aşamasında temsilî veriyle `EXPLAIN ANALYZE` al. Sıralama maliyetini ve liste ile toplam sorgularındaki JOIN'leri ölçerek sonraki değişikliği belirle. |
| Kayıt adının yalnız sıfır genişlikli biçim karakterlerinden oluşabilmesi. | Kimlik doğrulaması kapsamındaki ad doğrulamasında görünür içerik kuralını ayrıca değerlendir. |
| Paralel görüşme ve proje yazımları kilit beklemesi oluşturabilir. | Ortak proje ve sıralı kullanıcı kilitleri uygulanıyor. Paralel görüşme onayı, proje kapatma ve anahtarlı başvuru yarışları izole MySQL testlerinde izleniyor. |
| Düşük öncelik. Görüşme metni için MySQL `TRIM` kontrolü servis ile aynı Unicode kapsamına sahip değil. | Ham yazımların ihtiyaçlarını değerlendir. Örneğin sıfır genişlikli karakterlerden oluşan bir gerekçeyi servis reddederken SQL kısıtı kabul edebilir. Gerekirse mevcut verilerle uyumlu ayrı bir ileri migration planla. |
| Düşük öncelik. Görüşme çakışma sorgusundaki JOIN ve öğrenci/danışman `OR` koşulu büyük veriyle işlem süresini uzatabilir. | Temsilî veriyle `EXPLAIN ANALYZE` çalıştır. Satır taramasını ve katılımcı kilitlerinin tutulma süresini ölç. Sonuca göre sorgu veya indeks değişikliğini değerlendir. |
| Tekil görüşme okuma. | Durum güncellemesinin yanıtı kaybolduğunda güncel kaydı doğrudan alabilmek için `GET /api/meetings/:meetingId` ucunu değerlendir. Proje sahipliği ve yetki dışı kayıtlar için mevcut `404` politikası korunmalı. |
| Görüşme API'sinde tarih aralığı filtresi yok. | Haftalık ajanda başlangıç gününe göre gerekli API sayfalarını okuyor. Veri hacmi büyüdüğünde yetki kapsamını ve takvim tamlığını koruyan bir tarih aralığı filtresini değerlendir. |
| Oturum çerezi yerel HTTP ve HTTPS ortamlarında farklı davranır. | Yerel Compose ve HTTPS ayarlarını açıkça ayır. Origin, çerez bayrakları ve çıkışı iki yapılandırmada doğrula. |
| Çıkış sonrası kopyalanmış JWT, süresi dolana kadar geçerli kalır. | Sunucu tarafı oturum iptali değerlendirmesi ayrı takip konusu. |
| Açık kayıt e-posta sahipliğini doğrulamıyor. | E-posta doğrulaması ve danışman hesabı çakışması ayrı takip konusu. |
| Ters proxy arkasında IP sınırı ortak sayaca dönüşebilir. | Dağıtım öncesi güvenilen proxy adreslerini ve paylaşılan sayaç ihtiyacını değerlendir. |
| JWT anahtar yapılandırması uzunluğu denetler. | Yüksek entropili anahtar üretimi README'de belgelenir. Daha güçlü yapılandırma güvencesi ayrı takip konusu. |
| Teslim arşivi eksik veya gizli dosya içeriyor olabilir. | Arşivi ayrı bir klasöre açarak `.git`, geçmiş, kaynak dosyaları, gizli bilgiler ve README kurulum adımlarını kontrol et. |

**Görev 002.** Windows ve Docker'da Vite derlemesi tamamlandı. Compose'ta Express çalıştı, gerçek MySQL bağlantısı kuruldu ve ilk migration kaydedildi. Migration tekrarında şemanın güncel olduğu doğrulandı. MySQL durdurulduğunda sağlık ucu 503, yeniden başladığında 200 döndürdü ve migration kaydı korundu. Chrome, Compose adresinden ve Vite geliştirme sunucusundan gerçek sağlık yanıtını aldı. Dört Jest/Supertest testi geçti.

**Görev 003.** Kullanıcı modeli, öğrenci kaydı, danışman oluşturma komutu ve JWT tabanlı oturum API'si tamamlandı. Ayrı MySQL test şemasında eşzamanlı e-posta tekrarının reddi, parola hash'i, gizli parola girişi, iki rolün oturumu ve çıkış doğrulandı.

**Görev 004.** Giriş, öğrenci kaydı, frontend oturum bağlamı, korumalı rol rotaları ve iki başlangıç paneli tamamlandı. Ayrı Compose projesinde Chrome ile gerçek kayıt, giriş, yenileme, yanlış role doğrudan erişim ve çıkış doğrulandı. Ağ hatası ve `429` arayüz senaryoları tarayıcıda kontrollü yanıtlarla sınandı. Proje ve görüşme iş akışları sonraki görevlerdedir.

**Görev 004 commit öncesi.** Yerel parola formları POST kullanır. İstek iptali ve sekiz saniyelik zaman aşımı, `AbortSignal.any()` çağrısı olmadan çalışır ve istek bittiğinde temizlenir. Yeni parolalarda satır sonu reddedilir. Geçici oturum hatalarında bağlantı geri geldiğinde yeniden doğrulama yapılır. Kayıt ekranından ayrılma bekleyen isteği iptal eder ve eski yönlendirmeyi engeller.

**Görev 005.** `.github/workflows/ci.yml` yapılandırması yerelde `actionlint` ile doğrulandı. Node.js 26.14.0 ve npm 11.21.3 ile iki `npm ci` kurulumu, 39 backend testi, 14 frontend testi ve Vite üretim derlemesi geçti. Docker imajı önbelleksiz derlendi. Compose'un `.env` yüklemesi kapalıyken ayrı test projesinde iki servis sağlıklı duruma geldi ve gerçek MySQL kimlik testi geçti. Test volume'u temizlendi. GitHub Actions üzerindeki ilk çalıştırmanın geçtiği kullanıcı tarafından doğrulandı.

**Görev 006.** Proje migration'ı, model ve rol denetimli yazım servisi eklendi. İzole MySQL'de temiz kurulum, geri alma ve Compose başlangıcında mevcut test kullanıcıları korunarak yeniden uygulama doğrulandı. İki bileşik indeks, FK davranışı, alan kısıtları ve ilişkili kullanıcı alanlarının sınırlandırılması doğrulandı. 59 backend ve 14 frontend testi, Vite üretim derlemesi, Docker sağlık kontrolleri ve mevcut kimlik entegrasyonu yerelde geçti. Ayrı Compose projesinde Chrome ile kayıt, iki rolün girişi, oturum yönetimi, rol panelleri ve sağlık ekranı yeniden doğrulandı. Mevcut CI komutları yeni testleri kapsıyor. Bu değişikliklerin GitHub çalıştırması bekleniyor.

**Görev 006 denetim düzeltmeleri.** Bileşik rol FK'leri, açık tür seçimi, kesin tür ve durum kodları, boşluk denetimi, kısmi güncelleme ve güvenli servis yanıtı eklendi. İzole MySQL'de hatalı eski kaydın yükseltmeyi durdurduğu ve kayıt düzeltildikten sonra yeniden denemenin başarılı olduğu doğrulandı. Yükseltme, bütünlük migration'ının geri alınması ve yeniden uygulanması geçerli kullanıcı ve proje kayıtlarını korudu. İlk proje migration'ının geri alma döngüsü ayrı test volume'unda geçti. Eşzamanlı atama ve rol değişikliğinin iki işlem sırası, gerçek kimlik API'si ve Compose sağlık kontrolleri geçti. 70 backend ve 14 frontend testi, Vite üretim derlemesi ve `actionlint` yerelde geçti. Ana veritabanında durum salt okunur olarak kontrol edildi ve proje migration'ları izole şemada uygulandı. GitHub Actions ve Chrome doğrulaması bu düzeltmeler için bekliyor.

**Görev 007.** İki dizin, proje listeleme ve detay, oluşturma, düzenleme, silme ve takip işlemleri eklendi. Rol ve sahiplik denetimi, filtreli toplam, durum geçişleri ve eşzamanlı yazımlar izole Compose projesinde gerçek HTTP istekleriyle doğrulandı. 131 backend ve 14 frontend testi, mevcut kimlik ve migration entegrasyonu, Chrome, Vite üretim derlemesi, `actionlint` ve `git diff --check` yerelde geçti. Mevcut CI komutları yeni testleri kapsıyor. Görev 007 değişikliklerinin GitHub üzerindeki çalıştırması bekleniyor.

**Görev 007 denetim düzeltmeleri.** DELETE için 64 KiB sınırlı gövde denetimi, eski kararları engelleyen revizyon karşılaştırması, görünür proje metni denetimi ve sıkı sorgu çözümleme eklendi. 164 backend ve 14 frontend testi geçti. İzole Compose ile temiz başlangıç, ileri migration, sabit uzunluklu ve chunked DELETE, eski kararlar ve eşzamanlı düzenleme sınandı. Chrome, Vite üretim derlemesi, `actionlint` ve `git diff --check` geçti. Bu düzeltmeler mevcut CI komutlarına bağlı. GitHub çalıştırması bekleniyor.

**Görev 007 revizyon güvenliği.** Boş test şemasında revizyon migration'ı up/down/up geçti. Dolu test şemasındaki geri alma girişimi reddedildi. Tablo tanımı, proje ve kullanıcı kayıtları, revizyon değerleri ve `SequelizeMeta` korundu. Revizyon 1 için verilmiş onay ve ret, başvuru revizyon 2'ye geçince ve geri alma girişimi reddedildikten sonra `409` döndürdü. Gzip ve diğer desteklenmeyen DELETE gövdeleri `415` döndürdü ve kayıt korundu. 165 backend ve 14 frontend testi, gerçek MySQL/HTTP entegrasyonu, Docker Compose sağlık kontrolleri, Chrome, Vite üretim derlemesi, `actionlint` ve `git diff --check` geçti. Bu değişikliklerin GitHub çalıştırması bekleniyor.

**Görev 008.** Rol panelleri, proje listesi, detay, öğrenci formları ve dizinler gerçek API'ye bağlandı. İzole Chrome senaryoları başvuru, düzenleme, silme, ret, yeniden gönderme, onay, ilerleme ve tamamlama ile revizyon çakışmasını doğruladı. 360, 768 ve 1440 piksel ekran görüntüleri `.cache/academicflow-screens-*` altında. 165 backend ve 19 frontend testi, izole MySQL entegrasyonu, üretim derlemesi, `actionlint` ve `git diff --check` geçti. Görev 007'nin GitHub çalıştırmasının geçtiği kullanıcı tarafından doğrulandı. Görev 008'in GitHub çalıştırması bekleniyor.

Görev 008 görsel iyileştirmesiyle genel bakış başlığı ve eylemleri ilk karede tam kontrastta gösterildi. Öğrenci ve danışman panellerine gerçek başvuru sayıları ve filtreli liste bağlantıları eklendi. Boş proje yönlendirmeleri, masaüstü başlık ölçeği ve marka simgesi güncellendi. 19 frontend testi, üretim derlemesi ve izole Chrome senaryoları tekrar geçti. 360, 768 ve 1440 pikselde güncel görüntüler animasyonlar tamamlandıktan sonra alındı.

**Görev 008 denetim düzeltmeleri.** Tekrar gönderimi tek projeye bağlayan migration, kısmi düzenleme ve çakışmada taslak koruma, liste odağı ve form kenarlığı kontrastı tamamlandı. İzole MySQL'de mevcut test kayıtları korunarak ileri migration, boş tabloda geri alıp yeniden uygulama ve dolu tabloda geri almanın reddi doğrulandı. Chrome, veritabanına kaydedilmiş ancak yanıtı kaybolmuş başvuruyu sayfa yenilemesinden sonra aynı anahtarla tekrar gönderdi ve tek proje bulunduğunu doğruladı. 170 backend ve 22 frontend testi, üretim derlemesi, `actionlint`, `git diff --check` ve Docker sağlık kontrolleri geçti. Bu değişikliklerin GitHub çalıştırması bekleniyor.

**Görev 008 son doğrulama düzeltmesi.** Proje oluşturma, işlem anahtarının sekme depolamasından geri okunmasına bağlandı. Chrome'da gerçek kota doluluğu ve simüle edilen erişim engeli, taslak korunarak ve API'ye istek çıkmadan yönetildi. İzole MySQL'de yanıtı kaybolan başvuru, erişim geri geldiğinde aynı anahtarla tekrar gönderildi ve tek kayıt kaldı. 170 backend ve 24 frontend testi, Chrome senaryoları ve üretim derlemesi geçti.

**Görev 008 yerel dağıtım.** Ana MySQL şemasının DPAPI ile şifreli yedeği doğrulandı. Güncel Compose uygulaması başlatıldı ve `project_submissions` dahil beş migration `up` olarak göründü. Kullanıcı ve proje satırlarının içeriği ile mevcut MySQL volume'u korundu. İki servis sağlıklı, sağlık ucu HTTP 200. Chrome'da güncel arayüzün ana sayfası, giriş ekranı ve oturumsuz kullanıcının korumalı rotadan girişe yönlendirilmesi doğrulandı.

**Görev 009.** Görüşme migration'ı, modeli ve servis kuralları hazır. İzole MySQL'de temiz kurulum, mevcut projelerle yükseltme, boş tabloda geri alıp yeniden uygulama ve görüşme kayıtları varken geri almanın reddi doğrulandı. UTC milisaniyeleri, rol ve zaman sınırları, aynı katılımcıyla paralel onay, bitişik aralıklar ve proje kapatma yarışı sınandı. 186 backend, 24 frontend testi, izole Compose sağlık kontrolleri, üretim derlemesi, `actionlint` ve `git diff --check` geçti. Görev 008'in GitHub Actions sonucu kullanıcı tarafından doğrulandı. Görev 009'un GitHub çalıştırması, görüşme REST API'si ve arayüzü bekliyor.

**Görev 009 denetim düzeltmeleri.** Anahtarlı başvuru ve görüşme işlemleri katılımcıları aynı sırada kilitliyor. Öğrenci ve danışman kimliğinin önce geldiği iki sırada da başvurunun görüşme talebi ve onayıyla çakışması izole MySQL'de sınandı. Aynı anahtarla güvenli tekrar ve önceki danışman silindikten sonra çalışmaya devam eden tekrar yanıtı doğrulandı. Görüşme girdisi ve `action` doğrulamaları geçersiz işlemleri transaction açmadan durduruyor. 203 backend ve 24 frontend testi, izole MySQL entegrasyonu, üretim derlemesi ve `git diff --check` geçti.

**Görev 009 yerel dağıtım.** DPAPI ile şifrelenen MySQL yedeğinin bütünlüğü doğrulandı. Güncel Compose uygulaması başlatıldı ve `meetings` dahil altı migration `up` durumunda doğrulandı. Mevcut kayıtlar ve MySQL volume'u korundu. İki servis sağlıklı ve `/api/health` HTTP 200 döndürüyor.

**Görev 010A.** `GET /api/meetings` için oturum ve rol denetimi, proje sahipliği, birleştirilebilir filtreler ve sayfalama eklendi. Supertest hatalı sorguları ve yetki sınırlarını doğruladı. İzole MySQL ve gerçek HTTP üzerinden iki rolün filtreli toplamları, UTC zamanları, eşit başlangıçlı kayıtların sırası ve boş sayfalar sınandı. 227 backend ve 24 frontend testi ile `git diff --check` geçti. Görüşme yazma uçları ve arayüzü sonraki aşamada.

**Görev 010B.** Görüşme talebi ve durum güncellemesi için iki yazma ucu hazır. İzole MySQL ve gerçek HTTP üzerinde rol ve sahiplik sınırları, durum geçişleri, bitişik aralıklar, iki katılımcı rolünde paralel onay, kayıp yanıt gövdesinden sonra talep tekrarı ve proje işlemleri doğrulandı. Yeni anahtar migration'ı temiz ve mevcut verili şemada sınandı. 248 backend ve 24 frontend testi, üretim derlemesi, iki Docker sağlık kontrolü, `actionlint` ve `git diff --check` geçti. Ana veritabanı migration'ı ve görüşme arayüzü sonraki aşamada.

**Görev 010 denetim düzeltmesi.** Talep ve onay işlemleri çakışma sorgusundan sonra saati yeniden doğruluyor. İzole MySQL'de başlangıçtan 1 ms önce yazımın gerçekleştiği, başlangıç anında ve 1 ms sonrasında yazımın reddedildiği doğrulandı. Kaydedilmiş talep başlangıç geçtikten sonra aynı anahtarla okunabildi. 248 backend ve 24 frontend testi, üretim derlemesi ve `git diff --check` geçti.

**Görev 010 yerel dağıtım.** MySQL yedeği DPAPI ile şifrelendi ve dosyadan tekrar okunarak SHA-256 özeti doğrulandı. Compose uygulaması yeniden derlendi ve `meeting-request-key` dahil yedi migration `up` durumunda doğrulandı. Mevcut kayıtlar ve MySQL volume'u korundu. İki servis sağlıklı ve `/api/health` HTTP 200 döndürdü.

**Görev 011.** Haftalık takvim, mobil ajanda, sayfalı görüşme geçmişi ve öğrenci talep formu mevcut API'lere bağlandı. Genel bakış ve proje detayı görüşmelerle bütünleşti. 248 backend, 33 frontend, izole MySQL ve Chrome testleri geçti. Chrome'da kayıp talep ve durum yanıtları, aynı anahtarla yeniden gönderim, depolama engeli ve kota, geçersiz işlem, 51 kayıtlı hafta, filtreler, sayfalama ve klavye odağı doğrulandı. 360, 768 ve 1440 piksel ekran görüntüleri `.cache/academicflow-screens-ihFU5B` altında. Üretim derlemesi, ayrı Compose projesinde servis sağlığı, `actionlint` ve `git diff --check` geçti.

**Görev 011 denetim düzeltmeleri.** Depolama erişimi geri geldiğinde form mevcut talebi ve anahtarı yeni taslağı silmeden kurtarıyor. `409` sonrası işlem geçersizleştiğinde odak diyalog başlığına, kapanışta güncel liste öğesine dönüyor. Açık diyalog bitiş anından hemen sonra tamamlama seçeneğini gösteriyor. Desteklenmeyen tarih ve ofsetler alan hatası olarak bildiriliyor. 248 backend ve 35 frontend testi, üretim derlemesi ve `git diff --check` geçti. Dört regresyon gerçek Chrome ve izole Compose/MySQL üzerinde doğrulandı.

**Görev 011 son odak düzeltmesi.** Gerçek Chrome ve izole MySQL testinde `MEETING_TIME_CONFLICT` sonrası odak yeniden etkinleşen onay düğmesine, `INVALID_MEETING_STATE` sonrası diyalog başlığına döndü. Her iki senaryoda Escape ile ilgili liste öğesine dönüş doğrulandı. 35 frontend testi, üretim derlemesi ve `git diff --check` geçti.

**Görev 011 liste yenilenirken odak.** Diyalog kapatıldığında liste yükleniyorsa sonuç başlığı geçici odak noktası. Görüşme döndüğünde ve odak hâlâ başlıktaysa ilgili öğe odaklanıyor. Görüşme filtre dışında kalırsa odak başlıkta kalıyor. Gerçek Chrome ve izole MySQL, iki `409` senaryosunu hızlı ve gecikmeli yanıtlarla ve kullanıcının başka bir öğeye geçmesiyle birlikte doğruladı.

**Görev 012.** Geri bildirim migration'ı, modeli ve oluşturma ile listeleme servisi hazır. İzole MySQL'de temiz kurulum, mevcut kullanıcı, proje ve görüşmelerle yükseltme, boş tabloda geri alıp yeniden uygulama ve dolu tabloda kayıtlarla metadata'nın korunması doğrulandı. Geri bildirim yazımıyla eşzamanlı tamamlama, silme ve katılımcı değişikliği sınandı. 262 backend ve 35 frontend testi, üretim derlemesi, `actionlint` ve `git diff --check` geçti. REST API, kalıcı tekrar gönderim anahtarı, arayüz ve ana veritabanına yerel dağıtım sonraki aşamada.

**Görev 012 denetim düzeltmeleri.** Yeni emojiler, birleşik karakterler ve çok dilli geri bildirimler izole MySQL'de kaydedilip birebir geri okundu. Uygulama görünürde boş içerikleri reddetti ve 65.535 UTF-8 bayt sınırı doğrulandı. Üst indeks veya tablo DDL'si sonrasında kesinti simüle edildi. Uyumlu mevcut şemada CLI kaydı tamamladı. Uyumsuz sütun, indeks, kontrol kısıtı ve yabancı anahtar senaryolarında kayıtlar ile migration metadata'sı değişmedi. Temiz kurulum, veriyle yükseltme ve geri alma senaryoları geçti. 263 backend ve 35 frontend testi, üretim derlemesi, `actionlint` ve `git diff --check` geçti.

**Görev 012 yerel dağıtım.** MySQL yedeği DPAPI ile şifrelendi ve dosyadan tekrar okunarak SHA-256 özeti doğrulandı. Compose uygulaması güncel kaynakla yeniden derlendi. `create-feedback` dahil sekiz migration `up` durumunda. Mevcut kayıtların ve MySQL volume'unun korunduğu, geri bildirim tablosunun tanımlandığı ve iki servisin sağlıklı olduğu doğrulandı. `/api/health` HTTP 200 döndürdü.

**Görev 013.** Geri bildirim okuma ve yazma uçları mevcut oturum, rol ve proje sahipliğiyle çalışıyor. İzole HTTP/MySQL testleri Unicode ve bayt sınırını, sayfalı toplamları, yanıt kaybından sonra anahtarlı tekrarı, çakışmayı, eşzamanlı yazımları ve tamamlanmış projede okumayı doğruladı. Yeni migration temiz şemada, mevcut kayıtlarla, kesinti sonrasında ve geri alma denetiminde sınandı. 286 backend ve 35 frontend testi, üretim derlemesi, izole Compose servis sağlığı, `actionlint` ve `git diff --check` geçti. Yerel ana veritabanına dağıtım ve geri bildirim arayüzü sonraki aşamada.

**Görev 013 denetim düzeltmesi.** Geri bildirim yazma ucu ham UTF-8 baytlarını JSON ayrıştırmasından önce doğruluyor. İzole HTTP/MySQL testinde bozuk baytlar `400 INVALID_JSON` döndürdü ve kayıt ya da işlem anahtarı oluşturmadı. Aynı anahtarla geçerli Unicode yazımı ve tekrarı başarılı oldu. 287 backend ve 35 frontend testi, izole MySQL entegrasyonu, üretim derlemesi ve `git diff --check` geçti. Sayfa istekleri arasındaki yeni kayıtların sınırları kaydırabileceği README'de belgelendi.

**Görev 013 yerel dağıtım.** MySQL yedeği DPAPI ile şifrelendi ve dosyadan tekrar okunarak SHA-256 özeti doğrulandı. Compose uygulaması güncel kaynakla yeniden derlendi. `add-feedback-request-key` dahil dokuz migration `up` durumunda. Mevcut kayıtlar ve MySQL volume'u korundu. Yeni sütun ve benzersiz indeks doğrulandı. İki servis sağlıklı ve `/api/health` HTTP 200 döndürdü.

**Görev 014.** Proje detayından açılan geri bildirim günlüğü, öğrenci ve danışman için İstanbul tarihleriyle sayfalı geçmiş sunuyor. Atanmış danışman etkin projede metni önizleyip gönderebiliyor. Gerçek Chrome ve izole Compose/MySQL ile iki rol, sayfalama, düz metin ve uzun Unicode içerik, yanıt kaybından sonra tamamlanmış projede kayıt kurtarma, depolama erişiminin geri gelmesi, gecikmiş yanıtlar ve klavye odağı doğrulandı. 287 backend ve 42 frontend testi, üretim derlemesi, izole Compose servis sağlığı, `actionlint` ve `git diff --check` geçti. 360, 768 ve 1440 piksel görüntüleri `.cache/academicflow-screens-su8O7q` altında. Bu değişikliklerin GitHub Actions çalıştırması bekliyor.

**Görev 014 denetim düzeltmeleri.** Gönderilmemiş taslaklar kullanıcı ve proje bazında sekme belleğinde tutuluyor. Sayfadan ayrılma ve çıkış uyarıları taslağın kaybolabileceği durumları bildiriyor. Depolama denetimi yazmayı ve geri okumayı doğruluyor. Önceki başarı mesajı yeni gönderim denemesi başladığında temizleniyor. Gerçek Chrome ve izole MySQL ile kota hatası sırasında gezinme, depolama kurtarma, başarısız ikinci gönderim ve eski GET ile POST yanıtlarının tarayıcıda okunmasından sonraki ekran durumu sınandı. 287 backend ve 44 frontend testi, üretim derlemesi ve `git diff --check` geçti.

**Görev 015.** Öğrenci ve danışman panelleri, oturuma göre kapsamlanan `GET /api/dashboard` üzerinden proje toplamlarını ve ilerlemeyi, rolün başvuru kuyruğunu, İstanbul saatine göre görüşmeleri ve son geri bildirimleri gösteriyor. Sınırlı özetler ve sayfalamadan bağımsız toplamlar izole MySQL ve gerçek HTTP üzerinde doğrulandı. 290 backend ve 44 frontend testi, gerçek Chrome senaryoları, üretim derlemesi, izole Compose sağlık kontrolleri, `actionlint` ve `git diff --check` geçti. 320, 360, 768 ve 1440 piksel görüntüleri `.cache/academicflow-screens-tojReg` altında. Bu değişikliklerin GitHub Actions çalıştırması bekliyor.

**Görev 015 denetim düzeltmeleri.** Genel bakış yalnızca yanıttaki `viewer` kimliği ve rolü doğrulanmış oturumla eşleştiğinde verileri gösteriyor. Chrome'da başka hesapla değişen oturum çerezi ve geciktirilen oturum doğrulaması sınandı. Proje toplamları, listeler ve diğer özetler aynı `REPEATABLE READ` anlık görüntüsünden okunuyor. İzole MySQL'de toplamlar okunduktan sonra başka bağlantıdan proje onayı işlendi ve ilk yanıtın aynı anlık görüntüde kaldığı doğrulandı. Kısmi hata davranışı korundu, danışman sayacı öğrenci diziniyle eşlendi ve reddedilen projeler dağılıma eklendi. 291 backend ve 44 frontend testi, üretim derlemesi ve `git diff --check` geçti.

**Görev 016.** Bildirim tablosu, ortak yayın servisi ve dört REST ucu hazır. Proje, görüşme ve geri bildirim yazımları ilgili bildirimi aynı transaction içinde kaydediyor. Temiz kurulum, mevcut kayıtlarla yükseltme, kesinti sonrası şemayı doğrulayarak devam etme ve geçmişi olan tablonun geri alınmasının reddi izole MySQL'de sınandı. Gerçek HTTP testleri alıcı kapsamı, anahtarlı tekrar, başarısız ve geri alınan yazımlar, proje silme ve danışman değişikliği, sayfalama ve toplu okumayı doğruladı. 299 backend ve 44 frontend testi, üretim derlemesi, izole Compose sağlık kontrolleri, `actionlint` ve `git diff --check` geçti. Ana veritabanına migration ve bildirim arayüzü sonraki görevlerin kapsamında.

**Görev 016 yerel dağıtım.** DPAPI ile şifrelenen MySQL yedeği dosyadan geri okunup çözülerek SHA-256 ile doğrulandı. Güncel Compose uygulaması yeniden derlendi. `create-notifications` dahil on migration uygulandı. Beş uygulama tablosunun sağlama toplamları, önceki dokuz `SequelizeMeta` kaydı ve mevcut MySQL volume'u korundu. Boş `notifications` tablosunun birincil anahtar dahil altı indeksi ve dört yabancı anahtarı doğrulandı. İki servis sağlıklı ve `/api/health` HTTP 200 döndürüyor. README'de görüşme hedefi liste görünümüne bağlandı ve sayısal bildirim kimliği ile bozuk yol kodlamasının hata kodları ayrı ayrı belgelendi.

**Görev 017.** Ortak başlığa bildirim çanı ve son dört bildirimin paneli, korumalı çalışma alanına filtreli geçmiş eklendi. Sayaç ve listeler ortak oturum kapsamına sahip. Arayüz 13 olayı Türkçe sunuyor ve erişilemeyen kayıtları bağlantısız gösteriyor. Bildirim API'si istekteki beklenen oturumu çerezle karşılaştırıyor. Gerçek Chrome ve izole MySQL ile iki rol arasında bildirim akışı, periyodik yenileme, klavye odağı, sayfalama, tekli ve toplu okuma, kayıp yanıt ve hesap değişimi doğrulandı. 300 backend ve 50 frontend testi, üretim derlemesi, izole Docker Compose sağlık kontrolleri, `actionlint` ve `git diff --check` geçti. 320, 360, 768 ve 1440 piksel ekran görüntüleri `.cache/academicflow-screens-KJwnNa` altında. Ana veritabanına ve yerel dağıtıma dokunulmadı.

**Görev 017 denetim düzeltmeleri.** Aynı hesabın yeniden doğrulanması devam eden bildirim işlemini ve görüntülenen satırları korur. Hesap değiştiğinde bildirim durumu yeni oturum kapsamına geçer. Açık bildirim geçmişi, sayaç ve gerekirse önizleme tek bir liste yanıtından beslenir. MySQL işlemi filtreli toplamı ve genel okunmamış toplamı aynı anlık görüntüden okur. Kullanıcının doğrulanmış okuma işlemleri kısa bir erişilebilir durum mesajı gösterir. Kayıp yazma yanıtında arayüz güncel kayıtları yeniden okur. Gerçek Chrome ve izole MySQL ile gecikmeli toplu okuma, yeni bildirimin okunmamış kalması, aynı hesaptaki klavye odağı, tek oturum sorgusu ve hesap değişimi doğrulandı. 300 backend ve 52 frontend testi, üretim derlemesi, `actionlint` ve `git diff --check` geçti.

**Görev 018B.** Meridyen, mevcut React erişim sınırları ve işlem akışlarıyla birleştirildi. Karşılama ve oturum sayfaları yerel araştırma rölyefini, proje detayları konu bağımsız marka desenini kullanıyor. Öğrenci paneli gerçek etkin proje ilerlemesini öne alıyor ve diğer durumları filtreli liste bağlantılarıyla açıyor. Danışman panelinde başvuru ve görüşme kararları önde. İlgili görüşme ve geri bildirim bölümleri mevcut rota ve API'lerle çalışıyor. Rol paneli bağlantısı hem oturumlu ana sayfada hem markada geçerli. Parola yardım metni öneri ile zorunlu kuralı ayırıyor. Arayüzdeki sağlık kartı kaldırıldı, işletim ucu korunuyor. Bildirim yazma hatası panelde ve geçmişte görünür kalıyor ve ortak çan bölgesindeki tek canlı uyarıdan duyuruluyor.

300 backend ve 52 frontend testi, izole MySQL entegrasyonu ve üretim derlemesi geçti. İzole Docker Compose üzerinde gerçek Chrome ile iki rolün akışları ve 320, 360, 390, 768, 1024 ve 1440 piksel düzenleri doğrulandı. İzole servislerin sağlık kontrolleri ve `/api/health` isteği geçti. Giriş, öğrenci paneli ve proje detayı 1440 ve 360 pikselde onaylanan prototiple karşılaştırıldı.

**Görev 018C.** Meridyen'in tipografisi, kapakları, panelleri, form kontrolleri ve satır aralıkları %100 yakınlaştırma için ayrı ayrı düzenlendi. Proje listesinde başlık bağlantıları belirginleştirildi ve proje türü ayrı sütuna alındı. Mobilde ilerleme göstergesi uzun başlıklarda kapak içinde kalıyor. Proje takibi ve yetkiye uygun işlemler açıklamadan önce geliyor. Parola yardımında 12 karakter alt sınırı ile öneriler ayrıldı. Sunucu kuralları değişmedi.

300 backend ve 52 frontend testi, izole MySQL entegrasyonu ve üretim derlemesi geçti. Gerçek Chrome'da iki rolün akışları 320, 360, 390, 768, 1024, 1366, 1440 ve 1920 piksel genişliklerde sınandı. 1366×768 örneğinde öğrencinin proje listesinde kaydırmadan okunabilen tam satır sayısı 5'ten 10'a çıktı ve sayfalama düğmeleri ekrana sığdı. 320×640 örneğinde danışmanın onay düğmesi alt menünün üstünde kaldı. Boş hesaplar, uzun başlık ve geri bildirimler, 51 görüşmeli hafta ve klavye odağı kontrol edildi. Karşılaştırmalar Git dışında `.cache/task018c/` altında tutuluyor.

**Görev 018C son denetim düzeltmeleri.** Mobil hesap menüsü rota değişiminde kapanıyor. Escape menü dışında da çalışıyor ve odak menü içindeyse hesap denetimine dönüyor. Inter ve Manrope lisans metinleri `public/licenses/` üzerinden üretim derlemesine ve Docker imajına alındı. İki lisansın dağıtılan uygulamadaki metinleri HTTP üzerinden kaynak dosyalarla birebir karşılaştırılıyor. Mobil bildirim hedefleri en az 44 piksel yüksekliğe sahip. Kayıt görseli üzerindeki başlık ve açıklama kontrastı güçlendirildi.

300 backend ve 52 frontend testi, üretim derlemesi ve izole Docker Compose üzerinde gerçek Chrome regresyonları geçti. 360 pikselde menü içi ve dışı Escape, klavye odağı, gezinme ve tarayıcı geri düğmesi doğrulandı. İki lisansın kaynak ve üretim çıktısındaki SHA-256 özetleri eşleşti, izole uygulamada HTTP 200 ile tam lisans metinleri sunuldu. Mobil bildirim hedeflerinin yüksekliği ve kayıt ekranında 360 ile 1366 pikselde görsel üzerindeki metin kontrastı doğrulandı. Ekran görüntüleri `.cache/academicflow-screens-2vXJ4O` altında saklanıyor.

**Görev 018C mobil hesap odağı.** Klavye odağı hesap menüsünden ayrıldığında menü kapanıyor ve ulaşılan kontrol odağı koruyor. 360 pikselde uzun kullanıcı adıyla bildirim filtresinin açık menüyle örtüşmesi yeniden üretildi. Tab ve Shift+Tab sırasında menünün kapandığı, filtrenin görünür ve klavyeyle kullanılabilir kaldığı doğrulandı. Önceki Escape, rota değişimi ve geri gezinme testleri dahil tüm izole Chrome regresyonları, 300 backend ve 52 frontend testi, üretim derlemesi ve `git diff --check` geçti.

**Görev 019.** Öğrenci açık proje ekranında ilerleme bildirimine tıkladığında eski yüzdeyi görmeye devam ediyordu. Bildirimden her gelişte proje detayı, günlük veya filtreli görüşme listesi güncel veriyi alıyor. Proje tamamlamayı engelleyen açık görüşmelere diyalogdan erişiliyor. %100 ilerleme, eksik gerekçe ve geçmiş başlangıç zamanı için kullanıcıya hangi işlemi yapacağı gösteriliyor.

Gerçek Chrome ve ayrı MySQL veritabanında kayıt, giriş, çıkış, oturum çerezi kaybı, proje kararları ve yeniden gönderim, görüşme ve geri bildirim akışları doğrulandı. Aynı adres açıkken ilerleme değişikliği, yeni geri bildirim ve görüşme iptali bildirimleriyle güncel kayıtlar görüntülendi. 300 backend ve 54 frontend testi, üretim derlemesi ve `git diff --check` geçti.

**Görev 020–021.** Akademik kabul kriterleri mevcut 23 REST işlemi, altı uygulama tablosu, iki kullanıcı rolü, gerçek ekranlar, liste işlemleri ve test altyapısı üzerinden değerlendirildi. 23 Aralık'ta 300 backend ve 54 frontend testi ile Vite üretim derlemesi başarılı oldu. Temiz main kopyasından izole Compose kurulumu, README'deki rastgele yerel yapılandırma üretimi, iki servis sağlık kontrolü, HTTP 200 ve on migration doğrulandı. Sentetik öğrenci ve danışman kayıtlarıyla gerçek Chrome'da giriş, proje listesi, form, panel ve detay görüntüleri alındı. Beş optimize JPEG toplam 621.747 bayt ve README'ye göreli bağlantılarla eklendi. README, kurulum, örnek hesaplar, ERD, API özeti, test, yapay zekâ kullanımı ve sınırlamalarla güncellendi.

Git'in erişilebilir geçmişindeki 366 blob, mevcut dosyalar ve teslim adayları gizli bilgi kalıpları, mevcut yerel gizli değerlerle eşleşme, yasaklı dosya yolları ve büyük çıktılar açısından tarandı. Bu kontrol bulgu üretmedi. En büyük geçmiş blob'u 240.566 baytlık backend kilit dosyasıydı. Mevcut 21 commit'in yazar ve commit tarihleri dört ISO haftasına yayılıyor.

Proje dışındaki `C:\Users\Yunus\AcademicFlow-Teslim\Prepare-AcademicFlow-Delivery.ps1` betiği commit edilmiş main dalını klonlar, gerçek `.git` diziniyle ZIP oluşturur ve arşivi açarak tüm commit kimliklerini, `git fsck` sonucunu, kaynak dosyalarının SHA-256 özetlerini ve temiz çalışma ağacını kontrol eder. Deneme ZIP'i mevcut 21 commit ve 151 izlenen dosyayla başarılı oldu. Asıl `1240606047_YunusCoban_BMB315.zip` dosyası final commit sonrası üretilecek. Ana MySQL veritabanı kullanımdaki volume ile korundu.
