# 02: Create a User from the command line and sign in

Status: ready-for-agent

**What to build:** A person who administers the API sets up a fresh database, creates a User with `npm run user:create -- <username>` and signs in to the running API with curl. This ticket adds the command-line tool on top of the user-creation module, makes `db:migrate` work when the database folder does not exist, and documents first setup in the README.

Spec: `.scratch/user-auth/spec.md`.

**Blocked by:** 01 (Sign in with username and password)

## Acceptance criteria

### Command-line tool

- [ ] `npm run user:create -- <username>` takes the username as an argument and creates the User through the user-creation module from ticket 01.
- [ ] The password is entered twice with hidden input in an interactive terminal, using Node.js built-ins only (no new dependency).
- [ ] Without an interactive terminal on standard input, the tool exits with an error and reads no password.
- [ ] The terminal returns to normal mode after success, after an error and after Ctrl+C.
- [ ] The password never appears in arguments, environment variables, logs or output.
- [ ] `.env` is loaded the same way as for the `dev` and `start` scripts.
- [ ] The tool always uses the ADR 0002 scrypt parameters.
- [ ] Taken username, invalid input, mismatched passwords or missing tables: exit code 1 and a clear message. Missing tables give a hint to run `npm run db:migrate`. Nothing is overwritten.
- [ ] Success prints the `id` and `username` of the new User.

### Migrations

- [ ] The drizzle-kit configuration creates the parent folder of the database file before it runs, unless the path is `:memory:`.
- [ ] The `db:*` scripts are otherwise unchanged.

### Documentation

- [ ] README: the `user:create` command, and a sign-in example with curl.
- [ ] README migration section: the incorrect claim that `db:*` scripts do not load `.env` is removed, and the limitation about the missing parent folder is removed.

### Manual checks (agreed in the spec)

- [ ] The tool in a real terminal: hidden input, password confirmation, terminal restore after success, error and Ctrl+C, refusal without an interactive terminal, `.env` loading, missing-tables hint.
- [ ] `db:migrate` with a temporary `DATABASE_PATH` whose parent folder does not exist.
- [ ] A User created with the tool signs in with curl against the server on localhost. Record whether curl stores the `Secure` cookie and sends it back.

### Checks

- [ ] `npm test`, `npm run lint`, `npm run typecheck`, `npm run format:check` and `npm run build` pass.
