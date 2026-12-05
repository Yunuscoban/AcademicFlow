import { Link, Route, Routes } from 'react-router';
import HealthPanel from './components/HealthPanel.jsx';
import { HealthProvider } from './context/HealthContext.jsx';

function Home() {
  return (
    <div className="grid gap-5 lg:grid-cols-[1.55fr_1fr]">
      <section className="intro flex min-h-72 flex-col justify-end rounded-3xl px-7 py-9 text-white sm:px-10 sm:py-12">
        <h1 className="max-w-lg text-4xl font-semibold tracking-tight sm:text-5xl">
          Tez ve proje danışmanlığı
        </h1>
        <p className="mt-5 max-w-md text-base leading-relaxed text-emerald-50/90">
          Öğrenci ve danışman arasındaki tez ve bitirme projesi sürecini takip etmek için geliştiriliyor.
        </p>
      </section>

      <HealthProvider>
        <HealthPanel />
      </HealthProvider>
    </div>
  );
}

function NotFound() {
  return (
    <section className="rounded-3xl border border-line bg-white p-8">
      <h1 className="text-2xl font-semibold">Sayfa bulunamadı</h1>
      <Link className="mt-4 inline-block font-medium text-accent underline" to="/">
        Ana sayfaya dön
      </Link>
    </section>
  );
}

export default function App() {
  return (
    <>
      <a className="skip-link" href="#main">İçeriğe geç</a>
      <header className="border-b border-line bg-white">
        <div className="mx-auto max-w-6xl px-5 py-4 sm:px-8">
          <Link to="/" className="inline-flex items-center gap-3 rounded text-xl font-semibold tracking-tight">
            <span aria-hidden="true" className="brand-mark" />
            AcademicFlow
          </Link>
        </div>
      </header>

      <main id="main" tabIndex={-1} className="mx-auto max-w-6xl px-5 py-10 sm:px-8 sm:py-16">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </main>
    </>
  );
}
