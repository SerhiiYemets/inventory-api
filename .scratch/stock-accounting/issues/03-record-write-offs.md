# 03: Record Write-offs without a negative Stock Balance

Status: ready-for-agent

**What to build:** A signed-in User records a Write-off. The API rejects a Write-off that is larger than the Stock Balance, also when several server processes handle Write-offs at the same time. The ticket adds the test setup with separate server processes.

Spec: `.scratch/stock-accounting/spec.md`.

**Blocked by:** 02 (Record Receipts and see Stock Balances)

## Acceptance criteria

### Write-offs

- [ ] `POST /products/:id/write-offs` gives `201` with the Movement format, `type` `"write_off"`, and a positive quantity.
- [ ] The author, time, comment, and quantity rules are the same as for a Receipt, including whole quantities for `pcs`.
- [ ] A Write-off of the full Stock Balance is accepted, and `GET /stock-balances` still lists the Product with `0`. After Receipts of `0.1` and `0.2`, a Write-off of `0.3` gives `0`.
- [ ] A Write-off that is 0.001 larger than the Stock Balance gives `409 insufficient_stock` with the current `stockBalance`. Without Movements, `stockBalance` is `0`.
- [ ] A corrective Write-off follows the same rule. A rejected Write-off does not change the Stock Balance.
- [ ] The Stock Balance stays exact when the totals of Receipts and of Write-offs each exceed `Number.MAX_SAFE_INTEGER` thousandths. The test prepares this artificial state by direct inserts that satisfy all database constraints. No constraint is weakened.

### Atomicity and concurrency

- [ ] Reading the Product, checking the quantity against its unit, checking the Stock Balance, and inserting the Movement run in one `IMMEDIATE` transaction.
- [ ] The setup with separate server processes follows the "Test setup" rules of the spec: a temporary database, explicit free ports, a readiness check with a time limit, a guaranteed stop and cleanup, and no dependence on fixed delays.
- [ ] Controlled order: the test takes the write lock through its own connection, writes a conflicting Write-off without a commit, and sends a Write-off request to a server process. It commits only after it observes that the process waits for the lock. The request gives `409 insufficient_stock`, and the Stock Balance is not negative.
- [ ] Parallel load: a Product in `pcs` has an initial Stock Balance of N whole units. More than N requests are sent at the same time to at least two server processes, and each request writes off exactly 1. Exactly N responses are `201`, all others are `409 insufficient_stock`, and the final Stock Balance is `0`.
- [ ] A write waits for the write lock for up to 5 seconds. After that, the response is `500 internal_error`, and nothing is recorded. This is checked with a Write-off and applies to all writes, because they use the same driver default.

### Access and errors

- [ ] The session is checked before JSON parsing. Without a valid session, `POST /products/:id/write-offs` gives `401 unauthorized`, also when the body is malformed JSON or too large.
- [ ] With a valid session, malformed JSON, an array, a missing body, and another content type give `400 invalid_request`.
- [ ] With a valid session, a body over the default size limit gives `413 invalid_request`, also when the id is invalid.
- [ ] Ids `abc`, `1abc`, `1.5`, `0`, `-1`, `01`, and a value above `Number.MAX_SAFE_INTEGER` give `400 invalid_request`. A valid unknown id gives `404 product_not_found`.
- [ ] An invalid body for an unknown Product gives `400`. A quantity of `1.5` for an unknown Product gives `404`, because the unit is not known. For an existing Product in `pcs`, a quantity of `1.5` gives `400`, also when it exceeds the Stock Balance.
- [ ] Authentication behavior and the shared error handler do not change.

### Documentation and checks

- [ ] `README.md` describes the new endpoints of this ticket, their errors, and limits, with examples in the existing style.
- [ ] Business rules are tested through the HTTP API of the app factory. Other seams are used only where the spec allows them.
- [ ] All existing tests pass without changes. Tests, lint, type check, format check, and build pass.
- [ ] No new dependency is added.
