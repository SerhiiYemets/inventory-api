# 05: Replace the session on a new sign-in

Status: done

**What to build:** When a User who already has a valid session cookie signs in again with correct credentials, the previous session is deleted and the new one is created in one database transaction. A failed sign-in keeps the current session.

Spec: `.scratch/user-auth/spec.md`.

**Blocked by:** 03 (Authenticated requests, default protection and the current User)

## Acceptance criteria

### Behavior

- [x] If the sign-in request carries a valid session cookie and the credentials are correct, the previous session is deleted and the new session is created in one database transaction.
- [x] If the credentials are wrong, the session from the request is not changed.
- [x] Sessions without the cookie in the request, for example on another device, are not affected.

### Tests (agreed seams)

- [x] HTTP seam: sign in, then sign in again with the first cookie and correct credentials. The old token gets `401` on `GET /auth/me`, and the new token works.
- [x] HTTP seam: sign in, then sign in again with the first cookie and a wrong password. The response is `401 {"error": "invalid_credentials"}`, and the old token still works on `GET /auth/me`.

### Checks

- [x] `npm test`, `npm run lint`, `npm run typecheck`, `npm run format:check` and `npm run build` pass.

## Comments

- "In one database transaction" is confirmed by code review: the DELETE and the INSERT both run through `tx` inside one `db.transaction`. There is no automated test of a rollback after a failure, as agreed: the tests do not check SQL or internals.
- The HTTP tests and a manual curl check confirm the visible behavior: the old token stops working, the new token works, a wrong password keeps the old session, and an independent session stays valid.
