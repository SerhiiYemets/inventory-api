# 01: Create and get a Product

Status: done

**What to build:** A signed-in User creates a Product with a name, a SKU, and a Unit of Measure, and gets it by id. This ticket also adds the one migration of the spec, with the Products and Movements tables. Changing a Product, Movements in the API, and Stock Balances are in later tickets.

Spec: `.scratch/stock-accounting/spec.md`.

**Blocked by:** None (can start immediately)

## Acceptance criteria

### Schema

- [x] One new generated migration creates Products and Movements as described in the spec. Existing tables do not change, and there are no triggers.
- [x] Tests on a migrated database show that it rejects a duplicate SKU, a zero or negative quantity, and an unknown Movement type.
- [x] Tests on a migrated database show that it rejects the deletion of a Product or a User with Movements.
- [x] Movement ids grow and are not reused. Movements have an index by Product that supports the history order.

### Create and get

- [x] `POST /products` gives `201`, and `GET /products/:id` gives `200`, both with `{"id","sku","name","unit"}`.
- [x] All three fields are required. A missing field, a wrong type, or a unit other than `pcs`, `kg`, `m`, `l` gives `400 invalid_request`. Unknown fields are ignored.
- [x] A SKU is trimmed, checked, and only then converted to upper case. 64 characters are accepted. 0 or 65 characters, an inner space, a Cyrillic letter, `ß`, and `ı` give `400`.
- [x] `ab-1` conflicts with `AB-1` and gives `409 sku_taken`. The conflict is detected through the database constraint.
- [x] A name is trimmed. 1 and 200 characters are accepted. An empty name, only spaces, and 201 characters give `400`. Lengths count Unicode code points. Two Products can have the same name.

### Parameters, access, and errors

- [x] Ids `abc`, `1abc`, `1.5`, `0`, `-1`, `01`, and a value above `Number.MAX_SAFE_INTEGER` give `400`. A valid unknown id gives `404 product_not_found`.
- [x] Both endpoints give `401` without a session. `POST /products` gives `401` also with malformed JSON.
- [x] With a session, malformed JSON, an array, a missing body, and another content type give `400`. A body that is too large gives `413 invalid_request`.
- [x] Authentication behavior and the shared error handler do not change.

### Documentation and checks

- [x] `README.md` describes the new endpoints of this ticket, their errors, and limits, with examples in the existing style.
- [x] Business rules are tested through the HTTP API of the app factory. Other seams are used only where the spec allows them.
- [x] All existing tests pass without changes. Tests, lint, type check, format check, and build pass.
- [x] No new dependency is added.
