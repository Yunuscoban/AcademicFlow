# AcademicFlow

AcademicFlow, BMB315 Web Programlama dersi için geliştirilen bir tez ve proje danışmanlık takip sistemidir. Öğrenciler danışman seçip tez ve bitirme projelerini yönetir, görüşme talep eder ve geri bildirimlerini takip eder. Danışmanlar kendilerine yönlendirilen projeleri değerlendirir, ilerlemeyi günceller ve görüşme sonuçlarını kaydeder.

## Mevcut durum

**Çalışan uygulama temeli.** Başlangıç ekranı API ve MySQL bağlantı durumunu `/api/health` üzerinden gösterir. İlk migration `users` tablosunu oluşturur. Kayıt, giriş, proje ve görüşme akışları sonraki aşamalardadır. Teknik tasarım ve kabul kriterileri [PROJECT_PLAN.md](PROJECT_PLAN.md) dosyasında yer alıyor.

## Teknolojiler

| Katman | Teknolojiler |
|---|---|
| Ön yüz | React, React Router, React Context, Vite, Tailwind CSS |
| API | Node.js 26 LTS, Express, Helmet |
| Veri | MySQL 8.4 LTS, Sequelize, Sequelize CLI migration dosyaları |
| Çalıştırma ve test | Docker Compose, Jest, Supertest |

Kimlik doğrulama aşamasında JWT ve bcrypt kullanılacak.

## Docker Compose ile çalıştırma

Docker Desktop açıkken, proje kökünde ilk kez kurulum yapıyorsan `.env.example` dosyasını `.env` olarak kopyala. `DB_PASSWORD` ve `DB_ROOT_PASSWORD` için birbirinden farklı yerel parolalar belirle. Yerel `.env` Git tarafından yok sayılır.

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
npm.cmd ci --prefix backend --cache .npm
npm.cmd test --prefix backend
```

Jest ve Supertest başlangıç testleri HTTP 200, 503, bağlantının toparlanması ve bilinmeyen API yolunda 404 yanıtını denetler. Bu testler kontrollü bağlantı taklidi kullanır. Gerçek MySQL bağlantısını Compose içindeki sağlık ucu doğrular.

## Örnek kullanım

| Rol | Örnek e-posta | Hesap oluşturma |
|---|---|---|
| Öğrenci | `ogrenci@example.test` | Uygulamanın kayıt ekranı |
| Danışman | `danisman@example.test` | Belgelenmiş operatör komutu |

Bu adresler sonraki aşama için örnektir. Hesap özelliği hazır olduğunda örnek hesapların parolaları yerel kurulumda belirlenecek. Teslim için çalışan uygulamadan alınmış 3–5 ekran görüntüsü burada yayımlanacak.

## Yapay zekâ kullanımı

OpenAI Codex, proje ortamının incelenmesinde, teknik planın hazırlanmasında, frontend ve backend temelinin yazılmasında, Docker yapılandırması ve başlangıç testlerinde kullanıldı. Uygulama geliştikçe katkılar ve doğrulamalar bu bölümde güncellenecek.
