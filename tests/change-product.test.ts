import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import type { Database } from "../src/db/client.js";
import { createUserAndSignIn } from "./support/auth.js";
import { openTestDatabase, TEST_SCRYPT_PARAMS } from "./support/db.js";

describe("PATCH /products/:id", () => {
  let db: Database;
  let app: ReturnType<typeof createApp>;
  let cookie: string;

  beforeEach(async () => {
    db = openTestDatabase();
    app = createApp({ db, scryptParams: TEST_SCRYPT_PARAMS });
    cookie = await createUserAndSignIn(db, app);
  });

  afterEach(() => {
    db.$client.close();
  });

  async function createProduct(sku = "A-1"): Promise<number> {
    const response = await request(app)
      .post("/products")
      .set("Cookie", cookie)
      .send({ sku, name: "Flour", unit: "kg" });
    expect(response.status).toBe(201);
    return response.body.id;
  }

  function patchProduct(id: string | number, body: object) {
    return request(app)
      .patch(`/products/${id}`)
      .set("Cookie", cookie)
      .send(body);
  }

  async function readProduct(id: number) {
    const response = await request(app)
      .get(`/products/${id}`)
      .set("Cookie", cookie);
    expect(response.status).toBe(200);
    return response.body;
  }

  async function recordMovement(
    id: number,
    type: "receipts" | "write-offs",
    quantity: number,
  ) {
    const response = await request(app)
      .post(`/products/${id}/${type}`)
      .set("Cookie", cookie)
      .send({ quantity });
    expect(response.status).toBe(201);
  }

  async function readStockBalance(id: number) {
    const response = await request(app)
      .get("/stock-balances")
      .set("Cookie", cookie);
    expect(response.status).toBe(200);
    return response.body.stockBalances.find(
      ({ productId }: { productId: number }) => productId === id,
    ).stockBalance;
  }

  describe("changed fields", () => {
    it.each([
      ["the name", { name: "Sugar" }],
      ["the SKU", { sku: "B-2" }],
      ["the unit", { unit: "pcs" }],
      ["the name and the SKU", { name: "Sugar", sku: "B-2" }],
      ["the name and the unit", { name: "Sugar", unit: "m" }],
      ["the SKU and the unit", { sku: "B-2", unit: "l" }],
      ["all fields", { name: "Sugar", sku: "B-2", unit: "pcs" }],
    ])("changes %s and keeps the other data", async (_case, fields) => {
      const id = await createProduct();
      const otherId = await createProduct("A-2");
      const expected = { id, sku: "A-1", name: "Flour", unit: "kg", ...fields };

      const response = await patchProduct(id, fields);

      expect(response.status).toBe(200);
      expect(response.body).toEqual(expected);
      expect(await readProduct(id)).toEqual(expected);
      expect(await readProduct(otherId)).toEqual({
        id: otherId,
        sku: "A-2",
        name: "Flour",
        unit: "kg",
      });
    });
  });

  describe("validation", () => {
    it.each([
      ["trims and converts to upper case", " \tab-1\n", "AB-1"],
      ["accepts 1 character in", "x", "X"],
      ["accepts 64 characters in", "a".repeat(64), "A".repeat(64)],
    ])("%s a SKU", async (_case, sku, expected) => {
      const id = await createProduct();

      const response = await patchProduct(id, { sku });

      expect(response.status).toBe(200);
      expect(response.body.sku).toBe(expected);
      expect((await readProduct(id)).sku).toBe(expected);
    });

    it.each([
      ["trims", "  Борошно житнє ", "Борошно житнє"],
      ["accepts 1 character in", "x", "x"],
      [
        "accepts 200 code points in",
        "\u{1F35E}".repeat(200),
        "\u{1F35E}".repeat(200),
      ],
    ])("%s a name", async (_case, name, expected) => {
      const id = await createProduct();

      const response = await patchProduct(id, { name });

      expect(response.status).toBe(200);
      expect(response.body.name).toBe(expected);
      expect((await readProduct(id)).name).toBe(expected);
    });

    it("ignores unknown fields next to known ones", async () => {
      const id = await createProduct();

      const response = await patchProduct(id, {
        name: "Sugar",
        id: 77,
        stockBalance: 5,
      });

      const expected = { id, sku: "A-1", name: "Sugar", unit: "kg" };
      expect(response.status).toBe(200);
      expect(response.body).toEqual(expected);
      expect(await readProduct(id)).toEqual(expected);
    });

    it.each([
      ["no fields", {}],
      ["only unknown fields", { id: 77, stockBalance: 5 }],
      ["a null SKU", { name: "Sugar", unit: "m", sku: null }],
      ["a non-string SKU", { name: "Sugar", unit: "m", sku: 42 }],
      ["an empty SKU", { name: "Sugar", unit: "m", sku: "" }],
      ["a SKU of spaces", { name: "Sugar", unit: "m", sku: "   " }],
      ["a SKU with 65 characters", { name: "Sugar", sku: "a".repeat(65) }],
      ["a SKU with an inner space", { name: "Sugar", sku: "A 1" }],
      ["a SKU with a Cyrillic letter", { name: "Sugar", sku: "\u0410-1" }],
      ["a SKU with ß", { name: "Sugar", sku: "a\u00df" }],
      ["a SKU with ı", { name: "Sugar", sku: "a\u0131" }],
      ["a null name", { sku: "B-2", unit: "m", name: null }],
      ["a non-string name", { sku: "B-2", unit: "m", name: 42 }],
      ["an empty name", { sku: "B-2", unit: "m", name: "" }],
      ["a name of spaces", { sku: "B-2", unit: "m", name: "   " }],
      [
        "a name with 201 code points",
        { sku: "B-2", unit: "m", name: "\u{1F35E}".repeat(201) },
      ],
      ["a null unit", { sku: "B-2", name: "Sugar", unit: null }],
      ["a non-string unit", { sku: "B-2", name: "Sugar", unit: ["m"] }],
      ["an unknown unit", { sku: "B-2", name: "Sugar", unit: "g" }],
      ["a unit in upper case", { sku: "B-2", name: "Sugar", unit: "M" }],
    ])("rejects %s and changes nothing", async (_case, body) => {
      const id = await createProduct();
      const before = await readProduct(id);

      const response = await patchProduct(id, body);

      expect(response.status).toBe(400);
      expect(response.body).toEqual({ error: "invalid_request" });
      expect(await readProduct(id)).toEqual(before);
    });
  });

  describe("SKU of another Product", () => {
    it.each(["AB-1", "ab-1"])(
      "rejects the SKU %s and changes nothing",
      async (sku) => {
        const otherId = await createProduct("AB-1");
        const id = await createProduct("A-2");
        const other = await readProduct(otherId);
        const before = await readProduct(id);

        const response = await patchProduct(id, {
          name: "Sugar",
          sku,
          unit: "m",
        });

        expect(response.status).toBe(409);
        expect(response.body).toEqual({ error: "sku_taken" });
        expect(await readProduct(id)).toEqual(before);
        expect(await readProduct(otherId)).toEqual(other);
      },
    );

    it.each(["AB-1", "ab-1"])("accepts its own SKU as %s", async (sku) => {
      const id = await createProduct("AB-1");

      const response = await patchProduct(id, { sku, name: "Sugar" });

      const expected = { id, sku: "AB-1", name: "Sugar", unit: "kg" };
      expect(response.status).toBe(200);
      expect(response.body).toEqual(expected);
      expect(await readProduct(id)).toEqual(expected);
    });
  });

  describe("Product with Movements", () => {
    it("changes the name and the SKU", async () => {
      const id = await createProduct();
      await recordMovement(id, "receipts", 1.5);

      const response = await patchProduct(id, { name: "Sugar", sku: "b-2" });

      const expected = { id, sku: "B-2", name: "Sugar", unit: "kg" };
      expect(response.status).toBe(200);
      expect(response.body).toEqual(expected);
      expect(await readProduct(id)).toEqual(expected);
      expect(await readStockBalance(id)).toBe(1.5);
    });

    it.each([
      ["alone", {}],
      ["with other fields", { name: "Sugar", sku: "B-2" }],
    ])("accepts the same unit %s", async (_case, fields) => {
      const id = await createProduct();
      await recordMovement(id, "receipts", 1.5);

      const response = await patchProduct(id, { unit: "kg", ...fields });

      const expected = { id, sku: "A-1", name: "Flour", unit: "kg", ...fields };
      expect(response.status).toBe(200);
      expect(response.body).toEqual(expected);
      expect(await readProduct(id)).toEqual(expected);
    });

    it("rejects another unit and changes nothing", async () => {
      const id = await createProduct();
      await recordMovement(id, "receipts", 1.5);
      const before = await readProduct(id);

      const response = await patchProduct(id, {
        name: "Sugar",
        sku: "B-2",
        unit: "pcs",
      });

      expect(response.status).toBe(409);
      expect(response.body).toEqual({ error: "unit_locked" });
      expect(await readProduct(id)).toEqual(before);
    });

    it("rejects another unit when the Stock Balance is 0", async () => {
      const id = await createProduct();
      await recordMovement(id, "receipts", 2);
      await recordMovement(id, "write-offs", 2);
      expect(await readStockBalance(id)).toBe(0);
      const before = await readProduct(id);

      const response = await patchProduct(id, { unit: "pcs" });

      expect(response.status).toBe(409);
      expect(response.body).toEqual({ error: "unit_locked" });
      expect(await readProduct(id)).toEqual(before);
    });

    it("reports unit_locked before sku_taken and changes nothing", async () => {
      await createProduct("B-2");
      const id = await createProduct();
      await recordMovement(id, "receipts", 1);
      const before = await readProduct(id);

      const response = await patchProduct(id, {
        name: "Sugar",
        sku: "b-2",
        unit: "pcs",
      });

      expect(response.status).toBe(409);
      expect(response.body).toEqual({ error: "unit_locked" });
      expect(await readProduct(id)).toEqual(before);
    });

    it("reports sku_taken when the unit stays the same", async () => {
      await createProduct("B-2");
      const id = await createProduct();
      await recordMovement(id, "receipts", 1);
      const before = await readProduct(id);

      const response = await patchProduct(id, {
        name: "Sugar",
        sku: "B-2",
        unit: "kg",
      });

      expect(response.status).toBe(409);
      expect(response.body).toEqual({ error: "sku_taken" });
      expect(await readProduct(id)).toEqual(before);
    });

    it("does not lock the unit by a Movement of another Product", async () => {
      const otherId = await createProduct("B-2");
      const id = await createProduct();
      await recordMovement(otherId, "receipts", 1);

      const response = await patchProduct(id, { unit: "pcs" });

      expect(response.status).toBe(200);
      expect((await readProduct(id)).unit).toBe("pcs");
    });
  });

  describe("access and errors", () => {
    function patchRawBody(
      id: string | number,
      body: string,
      contentType = "application/json",
    ) {
      return request(app)
        .patch(`/products/${id}`)
        .set("Cookie", cookie)
        .set("Content-Type", contentType)
        .send(body);
    }

    const largeBody = JSON.stringify({ name: "a".repeat(200_000) });

    it.each([
      ["a valid body", '{"name":"Sugar"}'],
      ["malformed JSON", '{"name": "Sugar",'],
      ["a body that is too large", largeBody],
    ])("rejects %s without a session", async (_case, body) => {
      const id = await createProduct();
      const before = await readProduct(id);

      const response = await request(app)
        .patch(`/products/${id}`)
        .set("Content-Type", "application/json")
        .send(body);

      expect(response.status).toBe(401);
      expect(response.body).toEqual({ error: "unauthorized" });
      expect(await readProduct(id)).toEqual(before);
    });

    it.each([
      ["malformed JSON", "application/json", '{"name": "Sugar",'],
      ["JSON null", "application/json", "null"],
      ["a JSON array", "application/json", '[{"name":"Sugar"}]'],
      ["another content type", "text/plain", '{"name":"Sugar"}'],
    ])("rejects a body with %s", async (_case, contentType, body) => {
      const id = await createProduct();
      const before = await readProduct(id);

      const response = await patchRawBody(id, body, contentType);

      expect(response.status).toBe(400);
      expect(response.body).toEqual({ error: "invalid_request" });
      expect(await readProduct(id)).toEqual(before);
    });

    it("rejects a missing body", async () => {
      const id = await createProduct();
      const before = await readProduct(id);

      const response = await request(app)
        .patch(`/products/${id}`)
        .set("Cookie", cookie);

      expect(response.status).toBe(400);
      expect(response.body).toEqual({ error: "invalid_request" });
      expect(await readProduct(id)).toEqual(before);
    });

    it.each(["1", "abc"])(
      "rejects a body that is too large for the id %s",
      async (id) => {
        const productId = await createProduct();
        const before = await readProduct(productId);

        const response = await patchRawBody(id, largeBody);

        expect(response.status).toBe(413);
        expect(response.body).toEqual({ error: "invalid_request" });
        expect(await readProduct(productId)).toEqual(before);
      },
    );

    it.each(["abc", "1abc", "1.5", "0", "-1", "01", "9007199254740992"])(
      "rejects the id %s",
      async (id) => {
        const productId = await createProduct();
        const before = await readProduct(productId);

        const response = await patchProduct(id, { name: "Sugar" });

        expect(response.status).toBe(400);
        expect(response.body).toEqual({ error: "invalid_request" });
        expect(await readProduct(productId)).toEqual(before);
      },
    );

    it.each(["999", "9007199254740991"])(
      "reports the unknown id %s",
      async (id) => {
        await createProduct();

        const response = await patchProduct(id, { name: "Sugar" });

        expect(response.status).toBe(404);
        expect(response.body).toEqual({ error: "product_not_found" });
      },
    );

    it.each([{ name: "" }, {}])(
      "rejects the invalid body %j for an unknown Product as invalid",
      async (body) => {
        const response = await patchProduct(999, body);

        expect(response.status).toBe(400);
        expect(response.body).toEqual({ error: "invalid_request" });
      },
    );
  });
});
