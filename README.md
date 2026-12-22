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

### Migration limitations

- `db:generate` and `db:migrate` do not load `.env`. They use `DATABASE_PATH` from the shell environment, or `./data/inventory.db` by default.
- `db:migrate` fails if the parent folder of the database file does not exist. Start the server once, or create the folder manually.

## Health check

```sh
curl -i http://localhost:3000/health
```

- `200 {"status":"ok"}`: the server is running and the database responds.
- `503 {"status":"error"}`: the database does not respond.
