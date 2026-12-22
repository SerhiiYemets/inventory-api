# 04: Sign out

Status: ready-for-agent

**What to build:** A signed-in User calls `POST /auth/logout`. The current session is deleted, the cookie is cleared, and the old token stops working. Other sessions of the same User keep working.

Spec: `.scratch/user-auth/spec.md`.

**Blocked by:** 03 (Authenticated requests, default protection and the current User)

## Acceptance criteria

### Behavior

- [ ] `POST /auth/logout` requires authentication.
- [ ] With a valid session: deletes the current session, clears the cookie and returns `204`.
- [ ] The cookie is cleared as `__Host-session` with `HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0` and no `Domain`.
- [ ] Without a valid session: `401 {"error": "unauthorized"}`.
- [ ] Other sessions of the same User are not affected.

### Tests (agreed seams)

- [ ] HTTP seam: sign-out with a valid session returns `204` with the clearing cookie, and the old token then gets `401` on `GET /auth/me`.
- [ ] HTTP seam: sign-out without a valid session returns `401`.
- [ ] HTTP seam: a User signs in twice to get two sessions. Sign-out with one keeps the other valid on `GET /auth/me`.

### Documentation

- [ ] README: a curl example for sign-out.

### Checks

- [ ] `npm test`, `npm run lint`, `npm run typecheck`, `npm run format:check` and `npm run build` pass.
