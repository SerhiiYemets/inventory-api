# 02: Create a User from the command line and sign in

Status: done

**What to build:** A person who administers the API sets up a fresh database, creates a User with `npm run user:create -- <username>` and signs in to the running API with curl. This ticket adds the command-line tool on top of the user-creation module, makes `db:migrate` work when the database folder does not exist, and documents first setup in the README.

Spec: `.scratch/user-auth/spec.md`.

**Blocked by:** 01 (Sign in with username and password)

## Acceptance criteria

### Command-line tool

- [x] `npm run user:create -- <username>` takes the username as an argument and creates the User through the user-creation module from ticket 01.
- [x] The password is entered twice with hidden input in an interactive terminal, using Node.js built-ins only (no new dependency).
- [x] Without an interactive terminal on standard input, the tool exits with an error and reads no password.
- [x] The terminal returns to normal mode after success, after an error and after Ctrl+C.
- [x] The password never appears in arguments, environment variables, logs or output.
- [x] `.env` is loaded the same way as for the `dev` and `start` scripts.
- [x] The tool always uses the ADR 0002 scrypt parameters.
- [x] Taken username, invalid input, mismatched passwords or missing tables: exit code 1 and a clear message. Missing tables give a hint to run `npm run db:migrate`. Nothing is overwritten.
- [x] Success prints the `id` and `username` of the new User.

### Migrations

- [x] The drizzle-kit configuration creates the parent folder of the database file before it runs, unless the path is `:memory:`.
- [x] The `db:*` scripts are otherwise unchanged.

### Documentation

- [x] README: the `user:create` command, and a sign-in example with curl.
- [x] README migration section: the incorrect claim that `db:*` scripts do not load `.env` is removed, and the limitation about the missing parent folder is removed.

### Manual checks (agreed in the spec)

- [x] The tool in a real terminal: hidden input, password confirmation, terminal restore after success, error and Ctrl+C, refusal without an interactive terminal, `.env` loading, missing-tables hint.
- [x] `db:migrate` with a temporary `DATABASE_PATH` whose parent folder does not exist.
- [x] A User created with the tool signs in with curl against the server on localhost. Record whether curl stores the `Secure` cookie and sends it back.

### Checks

- [x] `npm test`, `npm run lint`, `npm run typecheck`, `npm run format:check` and `npm run build` pass.

## Comments

- The command-line tool has no automated tests, as agreed. It was checked manually in a pseudo-terminal with `/usr/bin/expect` (10 scenarios, terminal mode checked with `stty` after each one), and by the user in a real terminal: hidden input, User creation, missing tables, taken username, mismatched passwords, Ctrl+C and refusal without an interactive terminal.
- `.env` loading through `npm run user:create` was checked in a pseudo-terminal with `/usr/bin/expect`, in a temporary local clone of the repository with its own test `.env`. `DATABASE_PATH` was not set in the environment. The User was created in the database named in the test `.env`, and no `data/` folder was created in the clone. The project's own `.env` was not read or changed.
- `db:migrate` with a missing parent folder, and curl storing and sending back the `Secure` cookie, were checked manually.
- Update after the mentor's review: the first comment no longer describes the current state. Automated tests for the command-line tool were added in `tests/create-user-cli.test.ts`. They run the tool in a child process with a simulated terminal, so hidden input and terminal restore in a real terminal are covered only by the manual checks above.
