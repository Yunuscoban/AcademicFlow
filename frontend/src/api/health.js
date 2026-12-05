export async function getServiceHealth(signal) {
  const response = await fetch('/api/health', { signal, cache: 'no-store' });
  const body = await response.json();

  if (response.ok && body?.data?.status === 'ok' && body.data.database === 'up') {
    return 'healthy';
  }

  if (response.status === 503 && body?.error?.code === 'DATABASE_UNAVAILABLE') {
    return 'databaseUnavailable';
  }

  throw new Error('Unexpected health check response.');
}
