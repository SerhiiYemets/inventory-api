import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Database } from "../src/db/client.js";
import { openTestDatabase } from "./support/db.js";

describe("stock schema", () => {
  let db: Database;

  beforeEach(() => {
    db = openTestDatabase();
    db.$client.exec(`
      INSERT INTO users (id, username, password_hash, created_at)
      VALUES (1, 'ivan', 'hash', 0);
      INSERT INTO products (id, sku, name, unit)
      VALUES (1, 'A-1', 'Flour', 'kg');
    `);
  });

  afterEach(() => {
    db.$client.close();
  });

  function insertMovement(type = "receipt", quantity = 1000) {
    const result = db.$client
      .prepare(
        `INSERT INTO movements (product_id, type, quantity, user_id, created_at)
         VALUES (1, ?, ?, 1, 0)`,
      )
      .run(type, quantity);
    return Number(result.lastInsertRowid);
  }

  function countRows(table: "movements" | "products" | "users") {
    return db.$client.prepare(`SELECT COUNT(*) FROM ${table}`).pluck().get();
  }

  it("rejects a duplicate SKU", () => {
    expect(() =>
      db.$client.exec(
        "INSERT INTO products (sku, name, unit) VALUES ('A-1', 'Sugar', 'kg')",
      ),
    ).toThrow("UNIQUE constraint failed: products.sku");
    expect(countRows("products")).toBe(1);
  });

  it.each(["receipt", "write_off"])(
    "accepts a Movement of type %s with a positive quantity",
    (type) => {
      insertMovement(type, 1);

      expect(countRows("movements")).toBe(1);
    },
  );

  it.each([0, -1])("rejects a Movement with quantity %d", (quantity) => {
    expect(() => insertMovement("receipt", quantity)).toThrow(
      "CHECK constraint failed: movements_quantity_check",
    );
    expect(countRows("movements")).toBe(0);
  });

  it("rejects an unknown Movement type", () => {
    expect(() => insertMovement("transfer")).toThrow(
      "CHECK constraint failed: movements_type_check",
    );
    expect(countRows("movements")).toBe(0);
  });

  it.each(["products", "users"] as const)(
    "rejects a deletion from %s of a row with Movements",
    (table) => {
      insertMovement();

      expect(() => db.$client.exec(`DELETE FROM ${table}`)).toThrow(
        "FOREIGN KEY constraint failed",
      );
      expect(countRows(table)).toBe(1);
      expect(countRows("movements")).toBe(1);
    },
  );

  it("gives a new Movement a larger id than a deleted one", () => {
    const first = insertMovement();
    const second = insertMovement();
    db.$client.prepare("DELETE FROM movements WHERE id = ?").run(second);

    const third = insertMovement();

    expect(second).toBeGreaterThan(first);
    expect(third).toBeGreaterThan(second);
  });
});
