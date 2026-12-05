export const checkingSession = { status: 'checking', user: null };

export function authenticatedSession(user) {
  return { status: 'authenticated', user };
}

export function guestSession(notice = null) {
  return { status: 'guest', user: null, notice };
}

export function failedSession(previous, error) {
  if (error.status === 401) {
    return guestSession(previous.user ? 'expired' : previous.notice);
  }
  return { status: 'unavailable', user: previous.user, error };
}
