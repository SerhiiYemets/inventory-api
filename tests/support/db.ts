import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import type { ScryptParams } from "../../src/auth/password.js";
import { openDatabase } from "../../src/db/client.js";

export const TEST_SCRYPT_PARAMS: ScryptParams = { N: 2 ** 10, r: 8, p: 1 };

export function openTestDatabase() {
  const db = openDatabase(":memory:");
  migrate(db, { migrationsFolder: "./drizzle" });
  return db;
}
