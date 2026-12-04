# AkademiTrack

AkademiTrack, BMB315 Web Programlama dersi için geliştirilen bir tez ve proje danışmanlık takip sistemidir. Öğrenciler danışman seçip tez ve bitirme projelerini yönetir, görüşme talep eder ve geri bildirimlerini takip eder. Danışmanlar kendilerine yönlendirilen projeleri değerlendirir, ilerlemeyi günceller ve görüşme sonuçlarını kaydeder.

## Mevcut durum

**Teknik planlama aşamasında.** Depoda başlangıç belgeleri ve Git kuralları bulunuyor. Uygulama kodu, migration, Compose yapılandırması ve otomatik testler henüz hazırlanmadı. Teknik tasarım ve kabul kriterleri [PROJECT_PLAN.md](PROJECT_PLAN.md) dosyasında yer alıyor.

## Planlanan teknolojiler

| Katman | Teknolojiler |
|---|---|
| Ön yüz | React, React Router, React Context, Vite, Tailwind CSS |
| API ve kimlik doğrulama | Node.js, Express, JWT, bcrypt, Helmet |
| Veri | MySQL, Sequelize, sürümlü migration dosyaları |
| Çalıştırma ve test | Docker Compose, Jest, Supertest |

## Kurulum ve çalıştırma

Uygulama hazır olduğunda yerel kurulum için Docker Desktop ve Docker Compose kullanılacak. Depodaki gizlisiz `.env.example` dosyasından yerel `.env` hazırlanıp gerekli değerler girildikten sonra çalışma komutu `docker compose up --build` olacak. Gerekli ortam değişkenleri, uygulama adresi ve test komutları uygulamayla birlikte bu bölüme eklenecek.

## Örnek kullanım

| Rol | Örnek e-posta | Hesap oluşturma |
|---|---|---|
| Öğrenci | `ogrenci@example.test` | Uygulamanın kayıt ekranı |
| Danışman | `danisman@example.test` | Belgelenmiş operatör komutu |

Bu adresler örnektir. Her örnek hesabın parolası yerel kurulumda belirlenir. Teslim için çalışan uygulamadan alınmış 3–5 ekran görüntüsü burada yayımlanacak.

## Yapay zekâ kullanımı

OpenAI Codex, proje klasörü ve geliştirme ortamının incelenmesinde, teknik planın hazırlanmasında ve başlangıç dosyalarının yazımında kullanıldı. Uygulama geliştikçe yapay zekâ katkıları ve yapılan doğrulamalar bu bölümde güncellenecek.
