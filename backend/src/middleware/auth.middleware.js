const { HttpError } = require('../errors/http-error');
const { userIdentity } = require('../services/auth.service');

function unauthorized() {
  return new HttpError(401, 'AUTH_REQUIRED', 'Geçerli bir oturum gerekiyor.');
}

function createAuthenticate(User, sessions) {
  return async (request, _response, next) => {
    const userId = sessions.readUserId(request);
    if (!userId) throw unauthorized();

    const user = await User.findByPk(userId);
    if (!user) throw unauthorized();

    request.user = userIdentity(user);
    next();
  };
}

function requireRole(...roles) {
  return (request, _response, next) => {
    if (!request.user) throw unauthorized();
    if (!roles.includes(request.user.role)) {
      throw new HttpError(403, 'FORBIDDEN', 'Bu işlem için yetkiniz yok.');
    }
    next();
  };
}

module.exports = { createAuthenticate, requireRole };
