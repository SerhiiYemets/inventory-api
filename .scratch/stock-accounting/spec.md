# Spec: Stock accounting

Status: ready-for-agent

## Problem Statement

A small shop keeps goods in one warehouse. The API can sign in warehouse staff, but it does not know which goods the shop has or how much of them is in the warehouse. A User cannot record that goods arrived or left, cannot see what is in the warehouse now, and cannot find out who recorded a change. Nothing prevents a record that takes out more goods than the warehouse has.

## Solution

A signed-in User can:

- create a Product with a name, a SKU, and a Unit of Measure, and correct these fields later
- record a Receipt when goods enter the warehouse, and a Write-off when goods leave it
- see the Stock Balance of all Products
- see the history of Movements of one Product, including the User who recorded each Movement

The API rejects a Write-off that is larger than the Stock Balance, so a Stock Balance is never negative. Movements are permanent. A User corrects a mistake with an opposite Movement.

## User Stories

### Products

1. As a User, I want to create a Product with a name, a SKU, and a Unit of Measure, so that I can track it in the warehouse.
2. As a User, I want the API to reject a SKU that another Product has, so that a SKU identifies exactly one Product.
3. As a User, I want `ab-1` and `AB-1` to be the same SKU, so that letter case does not create duplicates.
4. As a User, I want the API to remove spaces around a SKU and a name, so that accidental spaces do not matter.
5. As a User, I want the API to reject Cyrillic and other non-ASCII characters in a SKU, so that two SKUs that look the same are not different.
6. As a User, I want to write a Product name in any language, so that I can use the names that the shop uses.
7. As a User, I want two Products to be able to have the same name, so that the SKU alone identifies a Product.
8. As a User, I want to choose the Unit of Measure from a fixed list, so that the same unit is not written in different ways.
9. As a User, I want to get one Product by its id, so that I can check its data.
10. As a User, I want to change the name of a Product at any time, so that I can correct it.
11. As a User, I want to change the SKU of a Product at any time, so that I can correct it.
12. As a User, I want to change the Unit of Measure while a Product has no Movements, so that I can correct a mistake made at creation.
13. As a User, I want the API to reject a different Unit of Measure after the first Movement, so that recorded quantities keep their meaning.
14. As a User, I want a change of several fields to apply completely or not at all, so that a rejected change does not leave a partly changed Product.

### Receipts and Write-offs

15. As a User, I want to record a Receipt, so that the Stock Balance grows when goods arrive.
16. As a User, I want to record a Write-off, so that the Stock Balance falls when goods leave for any reason.
17. As a User, I want to record quantities with up to three decimal places, so that I can track goods in kilograms, metres, and litres.
18. As a User, I want the API to accept only whole quantities of pieces, so that a mistake such as 1.5 pieces is not recorded.
19. As a User, I want the API to reject a quantity with too many decimal places instead of rounding it, so that the record matches what I entered.
20. As a User, I want to write off the full Stock Balance, so that the Stock Balance becomes exactly zero.
21. As a User, I want the API to reject a Write-off that is larger than the Stock Balance, so that the Stock Balance is never negative.
22. As a User, I want a rejected Write-off to tell me the current Stock Balance, so that I know how much I can write off.
23. As a User, I want this rule to hold when several Users record Write-offs at the same time, so that they cannot together take out more than there is.
24. As a User, I want to add an optional comment to a Movement, so that I can explain a sale, damage, or a correction.
25. As a User, I want to correct a wrong Movement with an opposite Movement, so that the history stays complete.
26. As a User, I want corrections to follow the same rules as all other Movements, so that a correction cannot make the Stock Balance negative.
27. As a User, I want the API to set the time of a Movement, so that nobody can record it with a different date.
28. As a User, I want the API to take the author of a Movement from my session, so that nobody can record a Movement in the name of another User.

### Stock Balances and history

29. As a User, I want to see the Stock Balance of all Products in one list, so that I know what is in the warehouse.
30. As a User, I want the list to include Products with a zero Stock Balance, so that I see what has run out.
31. As a User, I want the list sorted by SKU, so that I can find a Product in it.
32. As a User, I want to see the Movements of one Product, newest first, so that I can understand its Stock Balance.
33. As a User, I want to see the type, quantity, comment, author, and time of each Movement, so that I know what happened and who recorded it.
34. As a User, I want to read a long history in parts, so that each response stays small.
35. As a User, I want to know when there are no older Movements, so that I can stop loading.
36. As a User, I want new Movements not to shift the parts that I load, so that I do not see a Movement twice or miss one.

### Access and errors

37. As a User, I want every signed-in User to have the same rights, so that any staff member can do the work.
38. As the shop owner, I want requests without a valid session to be rejected, so that only staff can see or change stock data.
39. As the shop owner, I want the author of a Movement to stay in the history, so that I can always see who recorded it.
40. As an API client developer, I want a stable error code for each rejected request, so that the client can show a correct message.
41. As an API client developer, I want invalid parameters to be rejected and not replaced silently, so that I notice mistakes in the client.

## Implementation Decisions

### Domain language

- Use the terms from `GLOSSARY.md`: Product, SKU, Unit of Measure, Movement, Receipt, Write-off, Stock Balance, User.
- There is one warehouse. The model has no warehouse entity.
- A Movement belongs to exactly one Product. A delivery of ten Products is ten Receipts.

### Access rules

- Every endpoint in this spec requires a valid session. The existing authentication middleware covers them. Without a session, the response is `401 {"error":"unauthorized"}`.
- All Users have the same rights.
- Authentication behavior does not change.

### API overview

| Request                         | Purpose                                   | Success |
| ------------------------------- | ----------------------------------------- | ------- |
| `POST /products`                | Create a Product                          | `201`   |
| `GET /products/:id`             | Get a Product                             | `200`   |
| `PATCH /products/:id`           | Change the name, SKU, or Unit of Measure  | `200`   |
| `POST /products/:id/receipts`   | Record a Receipt                          | `201`   |
| `POST /products/:id/write-offs` | Record a Write-off                        | `201`   |
| `GET /products/:id/movements`   | Get the history of Movements of a Product | `200`   |
| `GET /stock-balances`           | Get the Stock Balances of all Products    | `200`   |

There is no `GET /products`. `GET /stock-balances` already returns all Products.

### Response formats

A Product, returned by create, get, and change:

`{"id":1,"sku":"A-1","name":"Flour","unit":"kg"}`

A Movement, returned by a recorded Receipt or Write-off and used in the history:

`{"id":7,"productId":1,"type":"receipt","quantity":1.5,"comment":null,"user":{"id":1,"username":"ivan"},"createdAt":"2026-12-23T10:00:00.000Z"}`

- `type` is `"receipt"` or `"write_off"`.
- `quantity` is always positive, also for a Write-off.
- `comment` is a string or `null`.
- `user` is the author.
- `createdAt` is ISO 8601 in UTC.

The history:

`{"movements":[...],"nextBefore":7}`, where `nextBefore` is a Movement id or `null`.

The Stock Balances:

`{"stockBalances":[{"productId":1,"sku":"A-1","name":"Flour","unit":"kg","stockBalance":1.5}]}`

A Stock Balance appears only in `GET /stock-balances` and in the `insufficient_stock` error.

### Errors

| Status | Body                                                | When                                                            |
| ------ | --------------------------------------------------- | --------------------------------------------------------------- |
| `400`  | `{"error":"invalid_request"}`                       | The body or a parameter is invalid                              |
| `401`  | `{"error":"unauthorized"}`                          | There is no valid session                                       |
| `404`  | `{"error":"product_not_found"}`                     | The id is valid, but there is no such Product                   |
| `409`  | `{"error":"sku_taken"}`                             | Another Product has the SKU                                     |
| `409`  | `{"error":"unit_locked"}`                           | The Unit of Measure would change, but the Product has Movements |
| `409`  | `{"error":"insufficient_stock","stockBalance":1.5}` | A Write-off is larger than the Stock Balance                    |
| `409`  | `{"error":"stock_balance_limit_exceeded"}`          | A Receipt would exceed the maximum Stock Balance                |
| `500`  | `{"error":"internal_error"}`                        | An unexpected failure, including a write lock timeout           |

- The new routes send domain errors directly, as the authentication routes do. The shared error handler does not change: it converts every `4xx` error that reaches it to `invalid_request`, so a domain error passed to it would lose its code.
- The shared error handler still handles malformed JSON (`400`), a body over the default size limit (`413` with `invalid_request`), and unexpected failures (`500`).
- The authentication middleware runs before the new routes, and each new route that has a body parses JSON itself, as `POST /auth/login` does. There is no global JSON parser. So a request without a valid session gives `401`, even if its body is malformed or too large. The public `POST /auth/login` still parses its body without a session.
- When several errors apply, checks run in this order:
  1. The session: `401`.
  2. JSON parsing: `400` for malformed JSON, `413` for a body that is too large.
  3. The format of parameters and body fields: `400`.
  4. The existence of the Product: `404`.
  5. Rules that depend on stored data: `400` for a fractional quantity of `pcs`, then the `409` errors. For a change of a Product, `unit_locked` comes before `sku_taken`.

### Body and parameter validation

- A body must be a JSON object. A missing body, another content type, or an array gives `400`.
- Unknown body fields are ignored, as in `POST /auth/login`. This includes an author, a time, or a type sent by the client.
- A Product id and `before` must be a positive decimal integer in canonical form: only digits, no sign, spaces, fraction, exponent, or leading zero, and not larger than `Number.MAX_SAFE_INTEGER`. Validate the complete text. Values such as `abc`, `1abc`, `1.5`, `0`, `-1`, and `01` give `400`.
- `limit` follows the same format and must be from 1 to 200. A larger value gives `400` and is not reduced to 200.
- An empty or repeated `limit` or `before` gives `400`.
- Lengths count Unicode code points, as for passwords.

### Products

- **SKU**: required, a string. Remove leading and trailing whitespace. Then check that it has 1–64 characters from `A-Z`, `a-z`, `0-9`, `.`, `_`, `-`, `/`. Convert it to upper case only after this check, because `toUpperCase` turns some non-ASCII characters into ASCII ones: `ß` becomes `SS` and `ı` becomes `I`. Store and return the upper-case form.
- **Name**: required, a string. Remove leading and trailing whitespace. Then check that it has 1–200 characters. Any language is allowed. Names are not unique.
- **Unit of Measure**: required, exactly one of `pcs`, `kg`, `m`, `l`. The list is fixed in code. There is no conversion between units.
- Creation requires all three fields.
- A change accepts any subset of the three fields. A body with none of them gives `400`. A field that is present must be valid.
- The name and SKU can always change. A Product can be sent its own current SKU.
- The Unit of Measure can change only while the Product has no Movements. The same Unit of Measure is not a change and never gives `unit_locked`.
- A change applies all fields or none.
- The database enforces SKU uniqueness. A violation becomes `sku_taken`, so two simultaneous requests cannot create the same SKU.
- A Product cannot be deleted or archived.

### Quantities

Follow ADR 0003.

- A quantity in the API is a JSON number. A string gives `400`.
- It is greater than 0 and at most 1,000,000 for one Movement. The maximum itself is allowed.
- It has at most three decimal places. More decimal places give `400`. The API never rounds an invalid quantity.
- For `pcs`, it must be whole. JSON `2` and `2.0` are the same number, and both are accepted.
- Store it as an integer number of thousandths. Check the decimal representation of the number before the conversion. Do not use `Number.isInteger(quantity * 1000)`, because it rejects valid values such as `1.001`.

### Movements

- A Receipt and a Write-off accept `quantity` (required) and `comment` (optional).
- `comment` is a string, `null`, or absent. Remove leading and trailing whitespace. An empty result is stored as `null`. The maximum is 500 characters after trimming. Any other type gives `400`.
- The author is the User of the session. The time is the server time of the record.
- Movements are permanent. The API has no operation that changes or deletes them. A correction is an ordinary opposite Movement, without a special type and without exceptions from the rules.
- A Write-off up to and including the full Stock Balance is accepted. A larger one gives `insufficient_stock` with the current Stock Balance, and nothing is recorded.
- A Receipt that brings the Stock Balance to exactly 1,000,000,000 is accepted. A larger result gives `stock_balance_limit_exceeded`, and nothing is recorded.

### Stock Balance and atomicity

Follow ADR 0004.

- Calculate the Stock Balance in SQLite as one signed sum of integer thousandths. Do not store it. A Product without Movements has zero.
- Do not read separate totals of Receipts and Write-offs into JavaScript, and do not use `TOTAL()`.
- Run each check and its write in one `IMMEDIATE` transaction:
  - Write-off: read the Product, check the quantity against its Unit of Measure, check the Stock Balance, insert the Movement.
  - Receipt: read the Product, check the quantity against its Unit of Measure, check the maximum Stock Balance, insert the Movement.
  - Change of a Product: read the Product, check that it has no Movements if the Unit of Measure changes, update all fields.
- A write waits for the write lock for up to 5 seconds, the driver default. After that, the response is `500 internal_error`, and nothing is recorded.

### Stock Balances list

- It contains all Products, including those with a zero Stock Balance.
- It is sorted by SKU in ascending character order, so `A-10` comes before `A-2`.
- It has no filters, search, or pages. Without Products, the list is empty.

### History

- Movements are sorted by id in descending order. The order does not depend on the time.
- `limit` is optional, 50 by default and at most 200.
- `before` is optional. The response contains only Movements of this Product with a smaller id. The value does not have to be the id of an existing Movement of this Product.
- Read `limit + 1` Movements and return at most `limit`. If there is one more, `nextBefore` is the id of the last returned Movement. Otherwise it is `null`.
- A Product without Movements gives an empty list with `nextBefore` `null`. An unknown Product gives `404`.
- The history does not show the Stock Balance after each Movement.

### Schema changes

- **Products**: id, SKU (unique), name, Unit of Measure.
- **Movements**: id, Product, type, quantity in thousandths, comment (nullable), author, creation time. Movement ids grow and are not reused, as User ids are now.
- Checks in the database: a positive quantity and a valid Movement type.
- Foreign keys prevent the deletion of a Product or a User with Movements.
- Movements are indexed by Product, in a way that also supports the history order.
- There are no triggers.
- Existing tables do not change. The change is one new generated migration.

### Modules

- A Products module and a Movements module hold the validation, the rules, and the database access. They return a result with a typed error, as the User creation module does.
- Quantity validation and conversion are in one place and are used by all endpoints.
- The app factory registers the new routes after the authentication middleware. Its interface does not change.
- No new dependency is needed.

### Documentation

- Update `README.md` with the new endpoints, their errors, the limits, and examples in the existing style.

## Testing Decisions

### What makes a good test

- It checks behavior that a client can observe: the status, the body, and the results of later requests.
- It does not check internal function calls, SQL text, or module structure.
- After a rejected request, it checks that the history and the Stock Balance did not change.

### Testing seams

1. **HTTP API through the app factory (main seam, existing).** Tests send requests to the app with an in-memory database that has all migrations applied, and sign in through `POST /auth/login`. All business rules, validation, contracts, and errors are tested here. Tests can insert rows directly only to prepare a state that is slow to reach through the API, such as a Stock Balance near the maximum.
2. **HTTP API of separate server processes on one database file (same interface, new test setup).** Concurrency cannot be tested in one process, because the synchronous driver never interleaves two transactions. These tests start the real server in at least two processes on one temporary database file. The test itself can also hold the write lock through its own connection.
3. **Migrated database (existing test helper).** Only for constraints that the API cannot show: they are tested with direct writes.

There are no separate unit tests of the internal modules. Quantity rules are tested through the main seam.

### Behaviors to cover: main seam

**Access**

- Each new endpoint gives `401` without a session. An endpoint with a body gives `401` also when the body is malformed JSON.

**Products**

- Create, get, and change return the agreed format and status.
- A SKU is trimmed and converted to upper case. `ab-1` conflicts with `AB-1` on creation and on change.
- A SKU with a Cyrillic letter, `ß`, `ı`, an inner space, 0 characters, or 65 characters gives `400`. A SKU with 64 characters is accepted.
- A name is trimmed. Names with 1 and 200 characters are accepted. An empty name, a name of spaces, and a name with 201 characters give `400`. Two Products can have the same name.
- An unknown Unit of Measure, a missing field on creation, and a field of a wrong type give `400`.
- A change without known fields gives `400`. Unknown fields next to known ones are ignored.
- The Unit of Measure can change without Movements and gives `unit_locked` with them. The same Unit of Measure with Movements is accepted.
- A change with a valid name and a rejected SKU or Unit of Measure changes nothing.
- A Product can be sent its own SKU.

**Quantities**

- `0.001`, `1.001`, `1.005`, `2.355`, `999999.999`, and `1000000` are accepted for `kg` and returned unchanged in the Movement, the history, and the Stock Balance.
- `0`, `-1`, `0.0001`, `1.2345`, `1.0005`, `1.0010000000000001`, `1e-7`, `1000000.001`, `"1.5"`, `null`, and a missing quantity give `400`.
- For `pcs`, `1.5` gives `400`, and `2` and `2.0` are accepted.
- Receipts of `0.1` and `0.2` give a Stock Balance of exactly `0.3`, and a Write-off of `0.3` then gives `0`.

**Movements**

- A Receipt and a Write-off return the agreed format with the session User as the author and the server time. An author, time, or type in the body has no effect.
- A Movement of a second User shows the second User.
- A comment is trimmed. An absent, `null`, empty, or blank comment is returned as `null`. 500 characters are accepted, and 501 give `400`.
- A Write-off of the full Stock Balance is accepted. A Write-off that is 0.001 larger gives `insufficient_stock` with the current Stock Balance.
- A Write-off for a Product without Movements gives `insufficient_stock` with `0`.
- A corrective Write-off that is larger than the Stock Balance is rejected.
- A Receipt to exactly the maximum Stock Balance is accepted. A Receipt that exceeds it by 0.001 gives `stock_balance_limit_exceeded`.

**Stock Balances**

- An empty database gives an empty list.
- The list includes Products without Movements and Products written off to zero, and it is sorted by SKU.
- Movements of one Product do not change the Stock Balance of another.
- The Stock Balance stays exact when the totals of all Receipts and of all Write-offs each exceed `Number.MAX_SAFE_INTEGER` thousandths. Prepare this state by inserting Movements directly, with quantities above the API limit for one Movement. This is an artificial state that only checks the aggregation. It is not a valid business scenario, and the API must still reject such quantities. The inserted rows must satisfy all database constraints. Do not remove, weaken, or disable a constraint for this test.

**History**

- It contains only Movements of the requested Product, sorted by id in descending order, also when several Movements have the same time or the clock goes back.
- The default is 50 Movements. `limit=1` and `limit=200` are accepted.
- `nextBefore` is `null` when the number of Movements equals `limit`, and is the last returned id when there is one more.
- Following `nextBefore` returns every Movement that existed when the first page was read exactly once, also when new Movements are recorded between requests. The new Movements do not appear on the later pages. They appear when the client reads the list again from the first page.
- An empty history gives an empty list with `nextBefore` `null`.

**Parameters and errors**

- Invalid ids (`abc`, `1abc`, `1.5`, `0`, `-1`, `01`, a value above `Number.MAX_SAFE_INTEGER`) give `400` on every endpoint with an id.
- `limit` with `0`, `201`, `500`, `10abc`, an empty value, or a repeated value gives `400`. The same applies to `before` with invalid values.
- A valid unknown id gives `404 product_not_found` on every endpoint with an id, including the history.
- Malformed JSON, an array, and a missing body give `400 invalid_request`.
- All existing authentication and health tests pass without changes.

### Behaviors to cover: separate processes

Test setup:

- Each test uses its own database file in a new temporary directory, with all migrations applied. It never uses the database from `.env` or the default path. The test removes the directory at the end, also after a failure.
- Each server process gets its own free port and the path of the temporary database explicitly.
- A test sends requests only after `GET /health` of each process returns `200`. This wait has a time limit. If a process exits early or does not become ready, the test fails with a clear error.
- The test always stops the processes that it started and waits for their exit, also after a failure. It asks them to stop first, and forces the stop only after a time limit. It closes its own database connections before it removes the directory.
- The order of operations depends on observed conditions, not on fixed delays. A process that waits for the write lock cannot answer other requests, because the driver is synchronous. So the test knows that a request waits for the lock when `GET /health` of the same process stops responding.

Controlled order: the test takes the write lock through its own connection, writes a conflicting change without a commit, and sends a request to a server process. When it observes that the process waits for the lock, it commits, within the 5-second wait. The request must use the committed state.

- The conflicting change is a Write-off that leaves too little stock: the Write-off request gives `409 insufficient_stock`, and the Stock Balance is not negative.
- The conflicting change is the first Movement of a Product: the request to change the Unit of Measure gives `409 unit_locked`.
- The conflicting change is a new Unit of Measure, from `kg` to `pcs`: a Receipt request with `1.5` gives `400`.

Parallel load, in addition to the controlled order. The expected result does not depend on the order in which the requests run:

- Many Write-offs of 1 are sent at the same time to at least two server processes, with more requests than the Stock Balance allows. The number of `201` responses equals the initial Stock Balance, all others are `409 insufficient_stock`, and the final Stock Balance is `0`.

### Behaviors to cover: migrated database

- The database rejects a duplicate SKU, a zero or negative quantity, and an unknown Movement type.
- The database rejects the deletion of a Product or a User with Movements.

### Prior art

- The login, logout, and authenticated request tests show the main seam: the app factory, an in-memory database, reduced scrypt parameters, sign-in with a cookie, and a fake clock for dates.
- The User creation tests show direct use of a migrated test database.
- There is no prior art for separate server processes. That setup is new.

## Out of Scope

- Several warehouses and transfers between them
- Documents with several lines
- Movements with a past or future date
- Changing or deleting Movements, and a special type for corrections
- Deleting or archiving Products
- Conversion between Units of Measure, and Units of Measure defined by Users
- Roles and permissions
- `GET /products`, and filters, search, or pages for Stock Balances
- Filters for the history, and the Stock Balance after each Movement
- A stored Stock Balance
- A minimum Stock Balance for a Product, and marking Products for reorder
- `Idempotency-Key` or other protection from repeated requests
- Database triggers
- Prices, suppliers, and customers
- Changes to authentication or to the shared error handler

## Further Notes

### Known limitations

- **Repeated requests**: if a client loses the connection before the response and sends the request again, the API handles it as a new request. If it passes all the usual checks, it records a duplicate Movement. For example, a repeated Write-off is rejected if the remaining Stock Balance is too small. A duplicate is visible in the history. A User corrects it with an opposite Movement.
- **Digits lost by JSON parsing**: `JSON.parse` turns `1.00100000000000000001` into `1.001` before validation, so the API accepts it as `1.001`. Extra decimal places that remain after parsing are rejected.
- **Corrections look like ordinary Movements**: only the comment can show that a Movement is a correction.
- **Growth of the history**: `GET /stock-balances` aggregates all Movements and becomes slower as the history grows. ADR 0004 accepts this.
- **Overflow in SQLite**: the sum can fail with `integer overflow` only after more than 9,223,372,036 Movements of the maximum quantity for one Product. The API then returns an error and not a wrong Stock Balance.
- **Manual database changes**: the application, not the database, enforces that a Stock Balance is not negative.

### References

- `GLOSSARY.md`
- ADR 0001: synchronous SQLite driver
- ADR 0003: quantities as integer thousandths
- ADR 0004: Stock Balance derived from Movements
