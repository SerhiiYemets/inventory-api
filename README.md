# Inventory API

Inventory management API for a small shop.

## Requirements

- Node.js 24 (see `.nvmrc`)
- npm

## Setup

```sh
npm install
cp .env.example .env
```

## Environment variables

| Variable        | Default               | Description                         |
| --------------- | --------------------- | ----------------------------------- |
| `PORT`          | `3000`                | HTTP port                           |
| `DATABASE_PATH` | `./data/inventory.db` | SQLite database file, or `:memory:` |

The `dev` and `start` scripts load `.env` if it exists.

## Scripts

| Script                 | Description                         |
| ---------------------- | ----------------------------------- |
| `npm run dev`          | Start the server in watch mode      |
| `npm run build`        | Compile TypeScript to `dist/`       |
| `npm start`            | Start the compiled server           |
| `npm test`             | Run the tests                       |
| `npm run lint`         | Lint the code                       |
| `npm run format`       | Format the code                     |
| `npm run format:check` | Check formatting                    |
| `npm run typecheck`    | Type-check the code                 |
| `npm run db:generate`  | Generate migrations from the schema |
| `npm run db:migrate`   | Apply migrations                    |
| `npm run user:create`  | Create a User                       |

### Migrations

- `db:generate` and `db:migrate` load `.env` through drizzle-kit. A `DATABASE_PATH` set in the shell takes precedence over `.env`.
- `db:migrate` creates the parent folder of the database file if it does not exist.
- The server does not apply migrations on startup. Run `npm run db:migrate` after setup and after each schema change.

## First setup

```sh
npm install
cp .env.example .env
npm run db:migrate
npm run user:create -- ivan
npm run dev
```

## Users

There is no public registration. Create a User from the command line:

```sh
npm run user:create -- <username>
```

- The command asks for the password twice, with hidden input. It works only in an interactive terminal.
- Username: 3–32 characters `a-z`, `0-9`, `.`, `_`, `-`. Leading and trailing spaces are removed, and the value is lowercased.
- Password: 12–128 characters.
- The command loads `.env` like the `dev` and `start` scripts, so it uses the same database as the server.
- On success, it prints the `id` and `username` of the new User. On error, it exits with code 1.

## Sign in

```sh
curl -i -c cookies.txt \
  -H 'Content-Type: application/json' \
  -d '{"username":"ivan","password":"<password>"}' \
  http://localhost:3000/auth/login
```

- `200 {"id":1,"username":"ivan"}`: the API sets the `__Host-session` cookie. `-c cookies.txt` saves it. Send it with later requests with `-b cookies.txt`.
- `401 {"error":"invalid_credentials"}`: wrong username or password.
- `400 {"error":"invalid_request"}`: the body is not JSON with string fields `username` and `password`.

The cookie has the `Secure` attribute. curl stores it and sends it back for `http://localhost`. On other hosts, use HTTPS.

## Authentication

- Public endpoints: `GET /health` and `POST /auth/login`.
- Every other request, including a request to a path that has no route, requires the `__Host-session` cookie with a valid session. Without it, the API returns `401 {"error":"unauthorized"}`.
- A session expires exactly 7 days after sign-in. Use does not extend it.

### Current User

```sh
curl -i -b cookies.txt http://localhost:3000/auth/me
```

- `200 {"id":1,"username":"ivan"}`: the User of the current session.
- `401 {"error":"unauthorized"}`: the cookie is missing, or the session is unknown or expired.

### Sign out

```sh
curl -i -X POST -b cookies.txt -c cookies.txt http://localhost:3000/auth/logout
```

- `204`: the API deletes the current session and clears the `__Host-session` cookie. The old token stops working. Other sessions of the same User stay valid.
- `401 {"error":"unauthorized"}`: the cookie is missing, or the session is unknown or expired.

## Products

All three endpoints require a session. Without it, they return `401 {"error":"unauthorized"}`.

### Create a Product

```sh
curl -i -b cookies.txt \
  -H 'Content-Type: application/json' \
  -d '{"sku":"a-1","name":"Flour","unit":"kg"}' \
  http://localhost:3000/products
```

- `201 {"id":1,"sku":"A-1","name":"Flour","unit":"kg"}`: the new Product.
- `400 {"error":"invalid_request"}`: the body is not a JSON object, or a field is missing or invalid.
- `409 {"error":"sku_taken"}`: another Product has this SKU.
- `413 {"error":"invalid_request"}`: the body is larger than 100 KB.

All three fields are required strings. Unknown fields are ignored.

- `sku`: 1–64 characters `A-Z`, `a-z`, `0-9`, `.`, `_`, `-`, `/`. Leading and trailing whitespace is removed, and the value is converted to upper case, so `ab-1` and `AB-1` are the same SKU.
- `name`: 1–200 characters in any language. Leading and trailing whitespace is removed. Names do not have to be unique.
- `unit`: the Unit of Measure, exactly one of `pcs`, `kg`, `m`, `l`.

### Get a Product

```sh
curl -i -b cookies.txt http://localhost:3000/products/1
```

- `200 {"id":1,"sku":"A-1","name":"Flour","unit":"kg"}`: the Product.
- `400 {"error":"invalid_request"}`: the id is not a positive integer without a sign or leading zeros, or it is larger than 9007199254740991.
- `404 {"error":"product_not_found"}`: there is no Product with this id.

### Change a Product

```sh
curl -i -X PATCH -b cookies.txt \
  -H 'Content-Type: application/json' \
  -d '{"name":"Rye flour","sku":"a-2"}' \
  http://localhost:3000/products/1
```

- `200 {"id":1,"sku":"A-2","name":"Rye flour","unit":"kg"}`: the changed Product.
- `400 {"error":"invalid_request"}`: the id is invalid, the body is not a JSON object, it has none of the fields `sku`, `name`, and `unit`, or one of these fields is invalid.
- `404 {"error":"product_not_found"}`: there is no Product with this id.
- `409 {"error":"unit_locked"}`: the Unit of Measure would change, but the Product has Movements.
- `409 {"error":"sku_taken"}`: another Product has this SKU.
- `413 {"error":"invalid_request"}`: the body is larger than 100 KB.
- `500 {"error":"internal_error"}`: an unexpected failure. This includes a wait of more than 5 seconds for the write lock of the database. Nothing is changed.

Send any subset of `sku`, `name`, and `unit`. They follow the same rules as for a new Product. A field with `null` is invalid. Unknown fields are ignored. A change applies all fields or none.

- `sku` and `name` can always change. A Product can be sent its own SKU.
- `unit` can change only while the Product has no Movements. A Stock Balance of `0` does not unlock it. The current `unit` is always accepted.
- If both `unit_locked` and `sku_taken` apply, the response is `unit_locked`.

## Receipts

A Receipt records that a quantity of a Product entered the warehouse. It is permanent. The endpoint requires a session. Without it, it returns `401 {"error":"unauthorized"}`.

### Record a Receipt

```sh
curl -i -b cookies.txt \
  -H 'Content-Type: application/json' \
  -d '{"quantity":1.5,"comment":"Morning delivery"}' \
  http://localhost:3000/products/1/receipts
```

- `201 {"id":1,"productId":1,"type":"receipt","quantity":1.5,"comment":"Morning delivery","user":{"id":1,"username":"ivan"},"createdAt":"2026-12-23T10:00:00.000Z"}`: the new Receipt. `user` is the User of the session, and `createdAt` is the server time in UTC.
- `400 {"error":"invalid_request"}`: the id is invalid, the body is not a JSON object, a field is missing or invalid, or the quantity is not whole for a Product in `pcs`.
- `404 {"error":"product_not_found"}`: there is no Product with this id.
- `409 {"error":"stock_balance_limit_exceeded"}`: the Stock Balance would exceed 1,000,000,000.
- `413 {"error":"invalid_request"}`: the body is larger than 100 KB.

Unknown fields are ignored, including an author, a time, or a type.

- `quantity`: required, a number greater than 0 and at most 1,000,000, with at most three decimal places. For `pcs`, it must be whole. The API does not round an invalid quantity.
- `comment`: optional, a string of at most 500 characters, or `null`. Leading and trailing whitespace is removed. An empty comment becomes `null`.

## Write-offs

A Write-off records that a quantity of a Product left the warehouse for any reason, including a sale, damage, or a correction. It is permanent. The endpoint requires a session. Without it, it returns `401 {"error":"unauthorized"}`.

### Record a Write-off

```sh
curl -i -b cookies.txt \
  -H 'Content-Type: application/json' \
  -d '{"quantity":0.5,"comment":"Sale"}' \
  http://localhost:3000/products/1/write-offs
```

- `201 {"id":2,"productId":1,"type":"write_off","quantity":0.5,"comment":"Sale","user":{"id":1,"username":"ivan"},"createdAt":"2026-12-23T11:00:00.000Z"}`: the new Write-off. `quantity` is positive. `user` is the User of the session, and `createdAt` is the server time in UTC.
- `400 {"error":"invalid_request"}`: the id is invalid, the body is not a JSON object, a field is missing or invalid, or the quantity is not whole for a Product in `pcs`.
- `404 {"error":"product_not_found"}`: there is no Product with this id.
- `409 {"error":"insufficient_stock","stockBalance":1.5}`: the quantity is larger than the Stock Balance. `stockBalance` is the current Stock Balance. Nothing is recorded.
- `413 {"error":"invalid_request"}`: the body is larger than 100 KB.
- `500 {"error":"internal_error"}`: an unexpected failure. This includes a wait of more than 5 seconds for the write lock of the database. Nothing is recorded.

`quantity` and `comment` follow the same rules as for a Receipt. A Write-off of the full Stock Balance is accepted, and the Stock Balance becomes `0`.

## History of Movements

The history shows the Receipts and Write-offs of one Product, newest first. The endpoint requires a session. Without it, it returns `401 {"error":"unauthorized"}`.

```sh
curl -i -b cookies.txt 'http://localhost:3000/products/1/movements?limit=1'
```

- `200 {"movements":[{"id":2,"productId":1,"type":"write_off","quantity":0.5,"comment":"Sale","user":{"id":1,"username":"ivan"},"createdAt":"2026-12-23T11:00:00.000Z"}],"nextBefore":2}`: a part of the history. `quantity` is always positive. `user` is the User who recorded the Movement.
- `400 {"error":"invalid_request"}`: the id, `limit`, or `before` is invalid.
- `404 {"error":"product_not_found"}`: there is no Product with this id.

Both parameters are optional. An empty or repeated value is invalid. Unknown parameters are ignored.

- `limit`: the maximum number of Movements in the response, an integer from 1 to 200 without a sign or leading zeros. The default is 50.
- `before`: a positive integer without a sign or leading zeros, at most 9007199254740991. The response contains only Movements with a smaller id. It does not have to be the id of an existing Movement.

Movements are sorted by id in descending order, not by time. A Product without Movements gives `{"movements":[],"nextBefore":null}`.

If there are older Movements, `nextBefore` is the id of the last Movement in the response. Send it as `before` to read the next part:

```sh
curl -i -b cookies.txt 'http://localhost:3000/products/1/movements?limit=1&before=2'
```

If `nextBefore` is `null`, there are no older Movements. Movements recorded between requests do not change the older parts. To see the new Movements, read again without `before`.

## Stock Balances

The endpoint requires a session. Without it, it returns `401 {"error":"unauthorized"}`.

```sh
curl -i -b cookies.txt http://localhost:3000/stock-balances
```

- `200 {"stockBalances":[{"productId":1,"sku":"A-1","name":"Flour","unit":"kg","stockBalance":1.5}]}`: the Stock Balances of all Products.

The list includes Products with a Stock Balance of `0`. It is sorted by SKU in character order, so `A-10` comes before `A-2`. Without Products, the list is empty.

## Health check

```sh
curl -i http://localhost:3000/health
```

- `200 {"status":"ok"}`: the server is running and the database responds.
- `503 {"status":"error"}`: the database does not respond.
