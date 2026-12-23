# 04: Read the history of Movements

Status: ready-for-agent

**What to build:** A signed-in User reads the Movements of one Product in parts, newest first, and sees who recorded each one.

Spec: `.scratch/stock-accounting/spec.md`.

**Blocked by:** 03 (Record Write-offs without a negative Stock Balance)

## Acceptance criteria

### Content and order

- [ ] `GET /products/:id/movements` gives `200` with `{"movements":[...],"nextBefore":...}`. Each Movement has the format of the spec, including its author.
- [ ] The history shows both Receipts and Write-offs with positive quantities. The accepted quantities from ticket 02, such as `1.001`, are returned unchanged.
- [ ] It contains only Movements of the requested Product. Rejected Receipts and Write-offs do not appear.
- [ ] Movements are sorted by id in descending order, also with equal times or when the clock goes back.
- [ ] A Product without Movements gives an empty list with `nextBefore` `null`.

### Parts of the history

- [ ] The default `limit` is 50. `1` and `200` are accepted. `0`, `201`, `500`, `10abc`, an empty value, and a repeated value give `400`.
- [ ] `before` returns only Movements with a smaller id. It does not have to be the id of an existing Movement of the Product. An invalid, empty, or repeated value gives `400`.
- [ ] The API reads `limit + 1` Movements and returns at most `limit`. If there are more Movements, `nextBefore` is the id of the last returned Movement. If there are no more, it is `null`, both when fewer Movements than `limit` are available and when their number equals `limit`.
- [ ] Following `nextBefore` returns every Movement that existed when the first page was read exactly once, also when new Movements are recorded between requests. New Movements appear after reading again from the first page.

### Access and errors

- [ ] The endpoint gives `401` without a session, `400` for invalid ids, and `404 product_not_found` for a valid unknown id.
- [ ] An invalid `limit` or `before` for an unknown Product gives `400`.

### Documentation and checks

- [ ] `README.md` describes the new endpoints of this ticket, their errors, and limits, with examples in the existing style.
- [ ] Business rules are tested through the HTTP API of the app factory. Other seams are used only where the spec allows them.
- [ ] All existing tests pass without changes. Tests, lint, type check, format check, and build pass.
- [ ] No new dependency is added.
