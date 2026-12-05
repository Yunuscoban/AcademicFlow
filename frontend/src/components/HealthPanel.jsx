import { useHealth } from '../context/HealthContext.jsx';

const labels = {
  checking: { text: 'Kontrol ediliyor', color: 'bg-slate-400' },
  available: { text: 'Bağlı', color: 'bg-emerald-600' },
  unavailable: { text: 'Erişilemiyor', color: 'bg-red-600' },
  unknown: { text: 'Doğrulanamadı', color: 'bg-slate-500' },
};

const statusLabels = {
  loading: { api: 'checking', database: 'checking' },
  healthy: { api: 'available', database: 'available' },
  databaseUnavailable: { api: 'available', database: 'unavailable' },
  apiUnavailable: { api: 'unavailable', database: 'unknown' },
};

function StatusRow({ service, status }) {
  const { text, color } = labels[status];

  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
      <dt className="font-medium">{service}</dt>
      <dd className="flex items-center gap-2 text-sm text-muted">
        <span aria-hidden="true" className={`size-2 rounded-full ${color}`} />
        {text}
      </dd>
    </div>
  );
}

export default function HealthPanel() {
  const { status, refresh } = useHealth();
  const { api, database } = statusLabels[status];

  return (
    <section aria-labelledby="health-title" className="rounded-3xl border border-line bg-white p-6 sm:p-8">
      <h2 id="health-title" className="text-2xl font-semibold tracking-tight">Sistem durumu</h2>
      <dl aria-live="polite" className="mt-4 divide-y divide-line border-y border-line">
        <StatusRow service="API" status={api} />
        <StatusRow service="Veritabanı" status={database} />
      </dl>
      <button
        type="button"
        onClick={refresh}
        disabled={status === 'loading'}
        className="mt-5 min-h-11 rounded-lg border border-line px-4 py-2 font-medium text-accent hover:border-accent hover:bg-canvas disabled:cursor-wait disabled:opacity-60"
      >
        Yenile
      </button>
    </section>
  );
}
