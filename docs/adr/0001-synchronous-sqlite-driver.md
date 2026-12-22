# 0001. Use the synchronous better-sqlite3 driver

## Status

Accepted

## Context

The API stores its data in SQLite through Drizzle ORM. Drizzle offers several SQLite drivers. The main candidates were `better-sqlite3`, which has a synchronous API, and `@libsql/client`, which has an asynchronous API and can also connect to remote libSQL or Turso databases.

The driver choice decides whether database calls in the application are synchronous or asynchronous. Every query and transaction in the codebase follows that choice.

## Decision

Use `better-sqlite3` 13.2.0 with `drizzle-orm/better-sqlite3`.

Version 13.x ships prebuilt Node-API binaries inside the npm package, so it does not download or compile anything at install time and works across Node.js versions.

## Consequences

- Queries and transactions are synchronous. Code that uses the database does not need `await`.
- The database must be a local file or in memory. Remote databases are not supported.
- Switching to an asynchronous driver later changes every call site that uses the database.
