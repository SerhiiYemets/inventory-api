# 04: Sign out

Status: done

**What to build:** A signed-in User calls `POST /auth/logout`. The current session is deleted, the cookie is cleared, and the old token stops working. Other sessions of the same User keep working.

Spec: `.scratch/user-auth/spec.md`.

**Blocked by:** 03 (Authenticated requests, default protection and the current User)

## Acceptance criteria

### Behavior

- [x] `POST /auth/logout` requires authentication.
- [x] With a valid session: deletes the current session, clears the cookie and returns `204`.
- [x] The cookie is cleared as `__Host-session` with `HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0` and no `Domain`.
- [x] Without a valid session: `401 {"error": "unauthorized"}`.
- [x] Other sessions of the same User are not affected.

### Tests (agreed seams)

- [x] HTTP seam: sign-out with a valid session returns `204` with the clearing cookie, and the old token then gets `401` on `GET /auth/me`.
- [x] HTTP seam: sign-out without a valid session returns `401`.
- [x] HTTP seam: a User signs in twice to get two sessions. Sign-out with one keeps the other valid on `GET /auth/me`.

### Documentation

- [x] README: a curl example for sign-out.

### Checks

- [x] `npm test`, `npm run lint`, `npm run typecheck`, `npm run format:check` and `npm run build` pass.
