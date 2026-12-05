function createAuthController(authService, sessions) {
  return {
    async register(request, response) {
      const user = await authService.registerStudent(request.authInput);
      response.status(201).json({ data: user });
    },
    async login(request, response) {
      const user = await authService.login(request.authInput);
      sessions.start(response, user.id);
      response.json({ data: user });
    },
    me(request, response) {
      response.json({ data: request.user });
    },
    logout(_request, response) {
      sessions.end(response);
      response.status(204).end();
    },
  };
}

module.exports = { createAuthController };
