const { parse } = require('cookie');
const jwt = require('jsonwebtoken');

const sessionName = 'academicflow_session';
const sessionSeconds = 30 * 60;
const issuer = 'academicflow';
const audience = 'academicflow-web';
const algorithm = 'HS256';

function createSessions(secret, localHttp) {
  const cookieOptions = { httpOnly: true, sameSite: 'lax', secure: !localHttp, path: '/' };

  function start(response, userId) {
    const token = jwt.sign({}, secret, {
      algorithm, issuer, audience, subject: String(userId), expiresIn: sessionSeconds,
    });
    response.cookie(sessionName, token, { ...cookieOptions, maxAge: sessionSeconds * 1000 });
  }

  function readUserId(request) {
    try {
      const token = parse(request.headers.cookie ?? '')[sessionName];
      if (!token) return null;

      const claims = jwt.verify(token, secret, {
        algorithms: [algorithm], issuer, audience, maxAge: sessionSeconds,
      });
      const now = Math.floor(Date.now() / 1000);
      if (typeof claims.sub !== 'string' || !/^[1-9]\d{0,9}$/.test(claims.sub)
        || Number(claims.sub) > 4294967295 || !Number.isInteger(claims.iat)
        || claims.iat <= 0 || claims.iat > now || !Number.isInteger(claims.exp)
        || claims.exp <= claims.iat || claims.exp - claims.iat > sessionSeconds) {
        return null;
      }
      return Number(claims.sub);
    } catch {
      return null;
    }
  }

  return {
    start,
    readUserId,
    end: (response) => response.clearCookie(sessionName, cookieOptions),
  };
}

module.exports = { createSessions };
