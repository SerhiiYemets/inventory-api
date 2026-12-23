# 0004. Derive the Stock Balance from Movements

## Status

Accepted

## Context

The API must return the current Stock Balance of every Product and must never let it become negative. The main candidates were:

- Calculate the Stock Balance from the Movements on each read. There is one source of truth, but a read becomes slower as the history grows.
- Store the Stock Balance in the Product and update it with each Movement. Reads are fast, but the stored value can differ from the history.

Movements are permanent, and the API serves one small shop.

## Decision

Calculate the Stock Balance as the sum of Receipts minus the sum of Write-offs. Do not store it. Index Movements by Product.

Calculate it in SQLite as one signed sum, where a Receipt adds its quantity and a Write-off subtracts it. Return only this result to JavaScript, and treat a Product without Movements as zero. Do not read separate totals of Receipts and Write-offs into JavaScript, and do not use the floating-point `TOTAL()`.

The maximum Stock Balance (ADR 0003) limits the result, but not the totals over the whole history:

- A separate total can exceed `Number.MAX_SAFE_INTEGER` after 9,007,199 Movements of the maximum quantity. `better-sqlite3` then returns an inexact number without an error. The signed sum avoids this, because its result is always between zero and the maximum Stock Balance.
- An intermediate value inside `SUM` can exceed the 64-bit integer range only after more than 9,223,372,036 Movements of the maximum quantity for one Product. SQLite then fails with `integer overflow` and does not return a wrong result. This risk is accepted.

Run each check and the write that depends on it in one `IMMEDIATE` transaction:

- A Write-off: read the Product, check the Stock Balance, and insert the Movement.
- A Receipt: read the Product, check the maximum Stock Balance, and insert the Movement.
- A change of the Unit of Measure: check that the Product has no Movements, and update the Product.

Check that a quantity suits the Unit of Measure, for example that pieces are whole, inside the same transaction as the insert. Otherwise the Unit of Measure can change between the check and the insert.

Enforce the rules that do not depend on the Stock Balance in the database too: a unique SKU, a positive quantity, a valid Movement type, and foreign keys that prevent the deletion of a Product or a User with Movements. Do not add triggers that block changes to Movements: the API has no operation that changes or deletes them.

Drizzle starts `DEFERRED` transactions by default, so set `behavior: "immediate"` explicitly. An `IMMEDIATE` transaction takes the write lock before its first read, so another connection cannot write between the check and the write.

## Consequences

- A successfully calculated Stock Balance matches the history of Movements.
- The rule that the Stock Balance is never negative is enforced by the application, not by the database. A manual change of the database can break it.
- A read of all Stock Balances aggregates all Movements. If this becomes too slow, a stored balance can be added later and filled from the Movements.
- One process with the synchronous driver (ADR 0001) cannot interleave two such transactions. Tests of concurrent Write-offs need several connections to one database file, in separate threads or processes.
- A connection waits for the write lock for up to 5 seconds, the `better-sqlite3` default. After that, the operation fails without a partial write.
