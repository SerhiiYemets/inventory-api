# 01: Sign in with username and password

Status: done

**What to build:** A User signs in with `POST /auth/login` and gets a session cookie. This is the first tracer bullet through every layer: the `users` and `sessions` tables and their migration, scrypt password hashing as decided in ADR 0002, the shared user-creation module, the session token, the cookie and the sign-in endpoint. Automated tests create Users through the user-creation module. The command-line tool, session validation on other routes, sign-out and session replacement are in later tickets.

Spec: `.scratch/user-auth/spec.md`.

**Blocked by:** None (can start immediately)

## Acceptance criteria

### Data and hashing

- [x] The `users` and `sessions` tables match the spec's schema, and the migration is generated with `npm run db:generate` and committed.
- [x] Passwords are hashed with scrypt as in ADR 0002: `N = 2^17`, `r = 8`, `p = 1`, 16-byte salt, 64-byte key, `maxmem = 256 MiB`, asynchronous `crypto.scrypt`, stored as `scrypt$<N>$<r>$<p>$<salt base64>$<hash base64>`, compared with `crypto.timingSafeEqual`. Verification uses the parameters stored in the hash.
- [x] The scrypt parameters are a dependency of the app factory, next to the database. The server does not pass them and uses the ADR 0002 parameters.

### User creation module

- [x] One module validates the username and password, hashes the password and inserts the User.
- [x] Username: trimmed, lowercased, allowed characters `a-z 0-9 . _ -` after that, length 3–32, stored only in normalized form, unique.
- [x] Password: 12–128 characters, no composition rules.
- [x] A taken username and invalid input are reported as distinct outcomes.

### Sign-in endpoint

- [x] `POST /auth/login` is public.
- [x] A body that is not JSON, or a missing or non-string `username` or `password`: `400 {"error": "invalid_request"}`.
- [x] The username is trimmed and lowercased before lookup. Format rules are not applied at sign-in.
- [x] Wrong password and unknown username both return `401 {"error": "invalid_credentials"}`. For an unknown username a hash is still computed.
- [x] Success: `200 {"id": <number>, "username": "<string>"}`, and a new session with a lifetime of exactly 7 days.
- [x] The session token is 32 random bytes, base64url in the cookie. The database stores only its SHA-256 hex hash.
- [x] The cookie is `__Host-session` with `HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=604800` and no `Domain`.
- [x] `GET /health` still works and stays public.

### Tests (agreed seams)

- [x] User creation seam: tests call the user-creation module directly with an in-memory database and reduced scrypt parameters. They cover username and password validation, normalization, taken usernames, and that the password is not stored in plain text.
- [x] HTTP seam: supertest against the app factory with an in-memory database and reduced scrypt parameters, Users created through the user-creation module. Tests cover sign-in success, wrong password, unknown username (same response), malformed body, the cookie name and every cookie attribute.
- [x] Reduced scrypt parameters appear only in automated tests.
- [x] `npm test`, `npm run lint`, `npm run typecheck`, `npm run format:check` and `npm run build` pass.

## Comments

- Verification sources: automated tests at the agreed seams, a manual curl check against the built server, and the approved code review.
- "For an unknown username a hash is still computed" is confirmed by code review only. The HTTP tests check that the response is the same, not that a hash is computed.
- "The database stores only its SHA-256 hex hash" is confirmed by a manual check of the `sessions` table. There is no automated test, because the spec allows a database check in HTTP tests only for an expired session.
