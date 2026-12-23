# Spec: User authentication

Status: done

## Problem Statement

The Inventory API has no access control. Anyone who can reach the server can call every endpoint. Warehouse staff need their own accounts, so that only signed-in Users can work with inventory data. Every endpoint added later must be protected by default, so that a developer cannot expose data by forgetting to add a check.

## Solution

Each warehouse staff member gets a User account with a username and a password. A person who administers the API creates Users with a command-line tool. There is no public registration.

A User signs in with a username and a password. The API creates a server-side session that lives for 7 days and sends a random session token in an HttpOnly cookie. Requests with a valid session cookie are authenticated. Signing out deletes the session, so the token stops working immediately.

Only the health check and sign-in are available without a session. Every other endpoint, including every future endpoint, requires a valid session unless it is explicitly made public.

Passwords are stored only as scrypt hashes (see ADR 0002).

## User Stories

1. As a User, I want to sign in with my username and password, so that I can use the API.
2. As a User, I want my username to be case-insensitive at sign-in, so that I can sign in with "Ivan" or "ivan".
3. As a User, I want leading and trailing spaces in my username to be ignored, so that an accidental space does not stop me from signing in.
4. As a User, I want the API to keep me signed in for 7 days, so that I do not have to sign in on every request.
5. As a User, I want my session to end after exactly 7 days, even if I use it every day, so that a stolen token cannot be used forever.
6. As a User, I want to sign out, so that nobody else can use my session on this device.
7. As a User, I want sign-out to make my token invalid on the server, so that a copied cookie stops working.
8. As a User, I want to stay signed in on several devices at the same time, so that I can use a terminal and a laptop.
9. As a User, I want sign-out on one device to keep my other sessions, so that I do not lose work elsewhere.
10. As a User, I want to see who I am signed in as, so that I can check that I use the correct account.
11. As a User, I want a failed sign-in attempt to keep my current session, so that a typo does not sign me out.
12. As a User, I want a new sign-in in the same browser to replace my previous session, so that old sessions do not pile up.
13. As a User, I want the same error for a wrong username and a wrong password, so that it is harder for attackers to find out which usernames exist.
14. As a User, I want a clear error when my sign-in request is malformed, so that I can fix the client.
15. As a User, I want my session cookie to be unreadable by page scripts, so that cross-site scripting cannot steal it.
16. As a User, I want my session cookie to be sent only over HTTPS and only to the API host, so that it cannot leak to other hosts or over plain HTTP.
17. As a User, I want my session cookie not to be sent with cross-site requests, so that other sites cannot act on my behalf.
18. As a User, I want my password stored only as a slow, salted hash, so that it is hard to recover from a database leak.
19. As a User, I want the session tokens in the database to be stored only as hashes, so that a database leak does not give access to live sessions.
20. As a person who administers the API, I want to create a User with a command-line tool, so that only authorized people get accounts.
21. As a person who administers the API, I want to enter the new password with hidden input, so that it does not appear on the screen.
22. As a person who administers the API, I want to type the password twice, so that a typo does not create an unusable account.
23. As a person who administers the API, I want the password never to be passed as an argument or environment variable, so that it does not end up in shell history or process lists.
24. As a person who administers the API, I want the terminal to return to normal mode after success, an error or Ctrl+C, so that my terminal keeps working.
25. As a person who administers the API, I want the tool to refuse to run without an interactive terminal, so that a password is never read from an unsafe source.
26. As a person who administers the API, I want the tool to reject a username that is already taken, so that no existing User is overwritten.
27. As a person who administers the API, I want the tool to reject an invalid username or password with a clear message, so that I can correct it.
28. As a person who administers the API, I want the tool to tell me to run migrations when the tables do not exist, so that I know how to fix it.
29. As a person who administers the API, I want the tool to print the id and username of the new User, so that I can confirm the result.
30. As a person who administers the API, I want the tool to use the same database as the server, including the value from `.env`, so that the User can sign in to the running API.
31. As a person who administers the API, I want `db:migrate` to work when the database folder does not exist yet, so that the first setup does not fail.
32. As a developer, I want every new endpoint to require authentication by default, so that I cannot expose data by mistake.
33. As a developer, I want a request to an unknown path without a session to be rejected as unauthenticated, so that the protection does not depend on a route existing.
34. As a developer, I want automated tests to use reduced scrypt parameters, so that the test suite stays fast.
35. As a developer, I want the API and the command-line tool always to use the parameters from ADR 0002, so that reduced parameters never reach real password hashes.
36. As a developer, I want the README to describe authentication, User creation and the migration behavior correctly, so that setup instructions are reliable.

## Implementation Decisions

### Domain language

- The person who signs in is a **User**: a warehouse staff member who has an account in the API (see the glossary).
- All Users have the same permissions. There are no roles.

### Access rules

- Without authentication, only `GET /health` and `POST /auth/login` are available.
- Public routes are registered before a global authentication middleware. Every route registered after it requires a valid session.
- A request without a valid session to any other path, including a path that has no route, gets `401`.
- GET endpoints do not change business data.

### API contracts

- `POST /auth/login` (public)
  - Request body: JSON with string fields `username` and `password`.
  - If the body is not JSON, or `username` or `password` is missing or not a string: `400 {"error": "invalid_request"}`.
  - The username is trimmed and lowercased before lookup. The username and password format rules are not applied at sign-in. Any strings go to the normal credential check.
  - Wrong username or wrong password: `401 {"error": "invalid_credentials"}`. The response is the same in both cases. For an unknown username, the API still computes a hash. This reduces the risk that the response time shows whether the username exists, but it does not guarantee equal response times.
  - Success: `200 {"id": <number>, "username": "<string>"}` and a new session cookie.
  - If the request carries a valid session cookie and the credentials are correct, the previous session is deleted and the new session is created in one database transaction.
  - If the credentials are wrong, the session from the request is not changed.
- `POST /auth/logout` (requires authentication)
  - With a valid session: deletes the current session, clears the cookie and returns `204`.
  - Without a valid session: `401 {"error": "unauthorized"}`.
  - Other sessions of the same User are not affected.
- `GET /auth/me` (requires authentication)
  - Returns `200 {"id": <number>, "username": "<string>"}` for the current User.
- Every authenticated route without a valid session returns `401 {"error": "unauthorized"}`.

### Sessions

- The session token is 32 cryptographically random bytes, encoded as base64url in the cookie.
- The database stores only the SHA-256 hash of the token (hex), never the token itself.
- A session lives exactly 7 days from its creation. Use does not extend it.
- A session is valid only before its expiry time. When the API finds an expired session during a request, it rejects the request with `401` and deletes that session.
- There is no background cleanup of expired sessions.
- A User can have several sessions at the same time.

### Cookie

- Name: `__Host-session`.
- Attributes: `HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=<remaining session lifetime in seconds>`. No `Domain` attribute.
- `Secure` is always set. There is no configuration switch for it.
- Sign-out clears the cookie with the same attributes and `Max-Age=0`.

### CSRF

- The only CSRF protection is `SameSite=Strict`. There are no CSRF tokens and no CORS configuration.
- The residual risk is recorded under Further Notes.

### Usernames and passwords

- Username: leading and trailing spaces are trimmed, then the value is lowercased. Allowed characters after that: `a-z`, `0-9`, `.`, `_`, `-`. Length 3–32. Usernames are unique; they are stored only in the normalized form.
- Password: 12–128 characters. No composition rules.
- The same rules apply wherever a User is created.

### Password hashing

- scrypt from `node:crypto`, as decided in ADR 0002: `N = 2^17`, `r = 8`, `p = 1`, random 16-byte salt, 64-byte derived key, `maxmem = 256 MiB`, asynchronous `crypto.scrypt`, comparison with `crypto.timingSafeEqual`.
- Stored format: `scrypt$<N>$<r>$<p>$<salt base64>$<hash base64>`. Verification uses the parameters stored in the hash.
- The scrypt parameters are a dependency of the app factory, next to the database. The API server and the command-line tool do not pass them and always use the ADR 0002 parameters. Only automated tests pass reduced parameters.

### User creation module

- One module creates a User: it validates the username and password, hashes the password and inserts the User. It reports a taken username and invalid input as distinct outcomes.
- The command-line tool and the automated tests both use this module.

### Command-line tool `npm run user:create -- <username>`

- The username is a command argument.
- The password is entered twice with hidden input in an interactive terminal. The input is implemented with Node.js built-ins, with no new dependency.
- If standard input is not an interactive terminal, the tool exits with an error and reads no password.
- The terminal returns to normal mode after success, after an error and after Ctrl+C.
- The password never appears in arguments, environment variables, logs or output.
- `.env` is loaded the same way as for the `dev` and `start` scripts.
- A taken username, invalid input, mismatched passwords or missing tables: exit code 1 and a clear message. Missing tables produce a hint to run `npm run db:migrate`. Nothing is overwritten.
- Success: prints the `id` and `username` of the new User.

### Schema changes

- `users`: `id` (integer primary key, autoincrement), `username` (text, unique, normalized), `password_hash` (text), `created_at` (integer, Unix time in milliseconds).
- `sessions`: `token_hash` (text primary key, SHA-256 hex), `user_id` (foreign key to `users.id`, `ON DELETE CASCADE`), `created_at` and `expires_at` (integer, Unix time in milliseconds), and an index on `user_id`.
- The migration is generated with `npm run db:generate` and committed. The server does not apply migrations on startup.

### Migration scripts

- The `db:*` scripts stay as they are. drizzle-kit 0.31.11 already loads `.env` from the project root, and a variable set in the shell takes precedence over `.env`. This was verified manually and matches the server's `--env-file-if-exists` behavior.
- The drizzle-kit configuration creates the parent folder of the database file before it runs, unless the path is `:memory:`. This matches what the server's database client already does.

### Documentation

- README: a section on authentication with curl examples, the `user:create` command, and a corrected migration section. The incorrect claim that `db:*` scripts do not load `.env` is removed, and the limitation about the missing parent folder is removed.
- No new environment variables.

## Testing Decisions

### What makes a good test

- Tests check external behavior: HTTP status codes, response bodies, `Set-Cookie` headers and the result of following requests. They do not check internal functions, middleware order or SQL.
- Each test uses a fresh in-memory database. The command-line tool tests use a fresh temporary database file instead, because the tool runs in a separate process.

### Agreed testing seams

1. **HTTP seam: the app factory with supertest.** Tests build the app with an in-memory database and reduced scrypt parameters, and send real HTTP requests through supertest. This is the existing seam used by the health check tests. It covers sign-in, sign-out, the current-User endpoint, cookie attributes, session replacement, error responses and default protection.
2. **User creation seam: the shared user-creation module.** Tests call it directly with an in-memory database and reduced scrypt parameters. It covers username and password validation, username normalization, taken usernames, and that the password is not stored in plain text. HTTP tests use the same module to create Users before they sign in.
3. **Time seam: Vitest fake `Date`.** Tests fake only `Date` (`vi.useFakeTimers({ toFake: ["Date"] })`) and move the clock with `vi.setSystemTime` to check the 7-day expiry. Timers and the scrypt thread pool keep working. No clock dependency is added to the code.
4. **Command-line seam: the tool in a child process.** Tests run `user:create` in a child process, type the password on standard input, and check the exit code, the output and the created User. Terminal mode is simulated: a test-only preload sets `isTTY` and records `setRawMode` calls. These tests do not check the behavior of a real terminal.

### Behaviors to cover

- Default protection: a request without a session to a path that has no explicit public route, including an unknown path, gets `401 {"error": "unauthorized"}`.
- Default protection of new routes: a test registers a new route on the app returned by the app factory, after the global authentication middleware. A request to it without a valid session gets `401 {"error": "unauthorized"}`. A request with a valid session reaches the route.
- `GET /health` stays public.
- Sign-in success, wrong password, unknown username (same response), malformed body.
- Cookie name and every cookie attribute, including `Max-Age` of 7 days on sign-in and `Max-Age=0` on sign-out.
- `GET /auth/me` with and without a valid session.
- Sign-out with a valid session (`204`, token no longer works) and without one (`401`).
- Sign-out on one session keeps another session of the same User valid.
- A successful sign-in with an existing valid session invalidates the old token. A failed sign-in keeps it valid.
- A session works just before 7 days and is rejected at 7 days.
- An expired session is deleted from the database after a request finds it. The test checks the `sessions` table directly through the test database. This is the only check of database state in the HTTP tests, because the deletion has no other external effect.
- Command-line tool: success, the ADR 0002 scrypt parameters, mismatched passwords, taken username, invalid input, missing tables, wrong arguments, Backspace, Ctrl+C at both prompts, refusal without an interactive terminal, and `.env` loading through `npm run user:create`.

### Manual checks

- The command-line tool in a real terminal: hidden input, password confirmation, terminal restore after success, error and Ctrl+C, refusal without an interactive terminal, `.env` loading, missing-tables hint. The automated tests only simulate the terminal, so hidden input and terminal restore in a real terminal are checked only here.
- The `Secure` session cookie with curl against the server on localhost: whether curl stores and sends it back.
- `db:migrate` with a temporary `DATABASE_PATH` whose parent folder does not exist.

### Prior art

- The health check tests: supertest against the app factory with an in-memory database, opened before each test and closed after it.

## Out of Scope

- Public registration and creating Users through the API.
- Roles and permissions.
- Rate limiting of sign-in attempts.
- Password change and password reset.
- Deactivation or deletion of Users.
- Sign-out from all devices.
- CSRF tokens, `Origin` checks and CORS.
- Background cleanup of expired sessions.
- Session renewal or sliding expiry.
- Applying migrations on server startup.

## Further Notes

### Known limitations

- **No rate limiting.** Sign-in attempts are not limited, so online password guessing is possible.
- **scrypt resource use.** One hash takes about 0.5 s and about 128 MiB of memory. With the default thread pool of 4 threads, four concurrent hash operations use about 512 MiB. This is the memory for hashing only, not an upper limit for the whole process. Many concurrent sign-in requests can use significant memory and CPU. This is accepted for this learning project.
- **CSRF from a sibling subdomain.** `SameSite=Strict` does not block requests from other subdomains of the same site. A compromised sibling subdomain can send authenticated requests. To revisit when a frontend appears.
- **`Secure` cookie over plain HTTP.** The cookie works over HTTPS and in browsers that treat `http://localhost` as a secure context. Over plain HTTP on any other host, browsers do not accept the cookie.
- **drizzle-kit `.env` loading.** The `db:*` scripts rely on drizzle-kit loading `.env` itself. This was verified only for drizzle-kit 0.31.11. Check it again after a drizzle-kit update.

### References

- Glossary: User.
- ADR 0001: synchronous better-sqlite3 driver (database calls are synchronous; the session replacement transaction is synchronous).
- ADR 0002: scrypt password hashing.
