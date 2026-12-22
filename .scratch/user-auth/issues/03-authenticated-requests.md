# 03: Authenticated requests, default protection and the current User

Status: ready-for-agent

**What to build:** A signed-in User calls `GET /auth/me` with the session cookie and sees their `id` and `username`. Every route except `GET /health` and `POST /auth/login` requires a valid session, including routes added later and unknown paths. Sessions expire exactly 7 days after creation, and an expired session is deleted when a request finds it.

Spec: `.scratch/user-auth/spec.md`.

**Blocked by:** 01 (Sign in with username and password)

## Acceptance criteria

### Behavior

- [ ] Public routes are registered before a global authentication middleware. Every route registered after it requires a valid session.
- [ ] A request without a valid session to any other path, including a path that has no route, gets `401 {"error": "unauthorized"}`.
- [ ] `GET /auth/me` with a valid session returns `200 {"id": <number>, "username": "<string>"}`.
- [ ] A session is valid only before its expiry time. Use does not extend it.
- [ ] When a request finds an expired session, it gets `401 {"error": "unauthorized"}` and the session is deleted from the database.
- [ ] `GET /health` and `POST /auth/login` stay public.

### Tests (agreed seams)

- [ ] HTTP seam: `GET /auth/me` with and without a valid session.
- [ ] HTTP seam: a request without a session to an unknown path gets `401`.
- [ ] HTTP seam: a test registers a new route on the app returned by the app factory, after the global authentication middleware. Without a valid session it gets `401 {"error": "unauthorized"}`. With a valid session the request reaches the route.
- [ ] Time seam: with only `Date` faked (`vi.useFakeTimers({ toFake: ["Date"] })`) and `vi.setSystemTime`, a session works just before 7 days and is rejected at 7 days.
- [ ] After a request finds an expired session, the test checks the `sessions` table directly and the session is gone.

### Documentation

- [ ] README: which endpoints are public, that all others require the session cookie, and a curl example for `GET /auth/me`.

### Checks

- [ ] `npm test`, `npm run lint`, `npm run typecheck`, `npm run format:check` and `npm run build` pass.
