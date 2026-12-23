# 02: Record Receipts and see Stock Balances

Status: ready-for-agent

**What to build:** A signed-in User records a Receipt and sees the Stock Balance of all Products. The ticket adds the shared quantity rules of ADR 0003 and the calculation of ADR 0004. Write-offs and the history are in later tickets.

Spec: `.scratch/stock-accounting/spec.md`.

**Blocked by:** 01 (Create and get a Product)

## Acceptance criteria

### Receipts

- [ ] `POST /products/:id/receipts` gives `201` with the Movement format of the spec and `type` `"receipt"`.
- [ ] The author is the session User, and the time is the server time in ISO 8601 UTC. An author, time, or type in the body has no effect. A Receipt of a second User shows the second User.
- [ ] A comment is trimmed. An absent, `null`, empty, or blank comment is returned as `null`. 500 characters are accepted. 501 characters or another type give `400`.

### Quantities

- [ ] For `kg`, `0.001`, `1.001`, `1.005`, `2.355`, `999999.999`, and `1000000` are accepted and returned unchanged in the Movement. Each value is checked with a new Product whose Stock Balance is `0`, so after the Receipt the Stock Balance equals the value exactly.
- [ ] `0`, `-1`, `0.0001`, `1.2345`, `1.0005`, `1.0010000000000001`, `1e-7`, `1000000.001`, `"1.5"`, `null`, and a missing quantity give `400`.
- [ ] For `pcs`, `1.5` gives `400`, and `2` and `2.0` are accepted.
- [ ] Quantities are stored as integer thousandths. Validation and conversion are in one place.

### Limit and atomicity

- [ ] A Receipt to exactly 1,000,000,000 is accepted. A Receipt that exceeds it by 0.001 gives `409 stock_balance_limit_exceeded`. Tests can prepare the state near the limit by direct inserts.
- [ ] Reading the Product, checking the quantity against its unit, checking the limit, and inserting the Movement run in one `IMMEDIATE` transaction.
- [ ] A rejected Receipt does not change the Stock Balance.

### Stock Balances

- [ ] `GET /stock-balances` gives `200` with the format of the spec. Without Products, the list is empty.
- [ ] The list includes Products without Movements, with `0`. It is sorted by SKU in character order, so `A-10` comes before `A-2`.
- [ ] Receipts of `0.1` and `0.2` give exactly `0.3`. Movements of one Product do not change the Stock Balance of another.
- [ ] The Stock Balance is one signed sum calculated in SQLite. It is not stored.
- [ ] `GET /stock-balances` gives `401 unauthorized` without a session.

### Access and errors

- [ ] The session is checked before JSON parsing. Without a valid session, `POST /products/:id/receipts` gives `401 unauthorized`, also when the body is malformed JSON or too large.
- [ ] With a valid session, malformed JSON, an array, a missing body, and another content type give `400 invalid_request`.
- [ ] With a valid session, a body over the default size limit gives `413 invalid_request`, also when the id is invalid.
- [ ] Ids `abc`, `1abc`, `1.5`, `0`, `-1`, `01`, and a value above `Number.MAX_SAFE_INTEGER` give `400 invalid_request`. A valid unknown id gives `404 product_not_found`.
- [ ] An invalid body for an unknown Product gives `400`. A quantity of `1.5` for an unknown Product gives `404`, because the unit is not known.
- [ ] Authentication behavior and the shared error handler do not change.

### Documentation and checks

- [ ] `README.md` describes the new endpoints of this ticket, their errors, and limits, with examples in the existing style.
- [ ] Business rules are tested through the HTTP API of the app factory. Other seams are used only where the spec allows them.
- [ ] All existing tests pass without changes. Tests, lint, type check, format check, and build pass.
- [ ] No new dependency is added.
