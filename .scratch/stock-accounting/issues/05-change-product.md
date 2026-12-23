# 05: Change a Product

Status: ready-for-agent

**What to build:** A signed-in User changes the name, SKU, or Unit of Measure of a Product. The Unit of Measure is locked after the first Movement, also when requests run at the same time.

Spec: `.scratch/stock-accounting/spec.md`.

**Blocked by:** 03 (Record Write-offs without a negative Stock Balance)

## Acceptance criteria

### Changes

- [ ] `PATCH /products/:id` accepts any subset of `name`, `sku`, and `unit`, and gives `200` with the changed Product.
- [ ] A body without any of these fields gives `400`. A present field follows the rules of ticket 01. Unknown fields next to known ones are ignored.
- [ ] The name and SKU can change also when the Product has Movements.
- [ ] A SKU of another Product gives `409 sku_taken`, also in another letter case. A Product can be sent its own SKU.
- [ ] The Unit of Measure can change without Movements. With Movements, a different unit gives `409 unit_locked`, and the same unit is accepted.
- [ ] If both `unit_locked` and `sku_taken` apply, the response is `unit_locked`.
- [ ] A change applies all fields or none. After a rejected change, `GET /products/:id` returns the old data.

### Atomicity and concurrency

- [ ] Reading the Product, checking for Movements, and updating all fields run in one `IMMEDIATE` transaction.
- [ ] Controlled order, as in ticket 03: the conflicting change is the first Movement of the Product, and a request to change the unit waits for the lock. After the commit, the request gives `409 unit_locked`.
- [ ] Controlled order, as in ticket 03: the conflicting change is a new unit, from `kg` to `pcs`, and a Receipt of `1.5` waits for the lock. After the commit, the request gives `400`, and nothing is recorded.

### Access and errors

- [ ] The session is checked before JSON parsing. Without a valid session, `PATCH /products/:id` gives `401 unauthorized`, also when the body is malformed JSON or too large.
- [ ] With a valid session, malformed JSON, an array, a missing body, and another content type give `400 invalid_request`.
- [ ] With a valid session, a body over the default size limit gives `413 invalid_request`, also when the id is invalid.
- [ ] Ids `abc`, `1abc`, `1.5`, `0`, `-1`, `01`, and a value above `Number.MAX_SAFE_INTEGER` give `400 invalid_request`. A valid unknown id gives `404 product_not_found`.
- [ ] An invalid body for an unknown Product gives `400`.
- [ ] Authentication behavior and the shared error handler do not change.

### Documentation and checks

- [ ] `README.md` describes the new endpoints of this ticket, their errors, and limits, with examples in the existing style.
- [ ] Business rules are tested through the HTTP API of the app factory. Other seams are used only where the spec allows them.
- [ ] All existing tests pass without changes. Tests, lint, type check, format check, and build pass.
- [ ] No new dependency is added.
