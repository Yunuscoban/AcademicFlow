function readAuthConfig(localHttp) {
  const secret = process.env.JWT_SECRET;
  if (!secret || Buffer.byteLength(secret, 'utf8') < 32 || !secret.trim()) {
    throw new Error('JWT_SECRET must contain at least 32 bytes.');
  }

  const defaultOrigins = localHttp
    ? `${new URL(`http://127.0.0.1:${process.env.APP_PORT || 8080}`).origin},http://127.0.0.1:5173`
    : '';
  const origins = new Set((process.env.APP_ORIGINS || defaultOrigins).split(',').map((value) => value.trim()));
  for (const origin of origins) {
    try {
      const url = new URL(origin);
      const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
      if (origin !== url.origin || (localHttp
        ? url.protocol !== 'http:' || !loopback
        : url.protocol !== 'https:')) {
        throw new Error('Invalid application origin.');
      }
    } catch {
      throw new Error('APP_ORIGINS must list exact origins for the configured HTTP or HTTPS mode.');
    }
  }

  return { secret, origins };
}

module.exports = { readAuthConfig };
