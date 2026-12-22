import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import Sqlite from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import * as schema from "./schema.js";

export function openDatabase(path: string) {
  const isMemory = path === ":memory:";
  if (!isMemory) {
    mkdirSync(dirname(path), { recursive: true });
  }

  const client = new Sqlite(path);
  client.pragma("foreign_keys = ON");
  if (!isMemory) {
    client.pragma("journal_mode = WAL");
  }

  return drizzle({ client, schema });
}

export type Database = ReturnType<typeof openDatabase>;
