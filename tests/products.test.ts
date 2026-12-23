import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import type { Database } from "../src/db/client.js";
import { createUserAndSignIn } from "./support/auth.js";
import { openTestDatabase, TEST_SCRYPT_PARAMS } from "./support/db.js";

describe("Products", () => {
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

  function postProduct(fields: object = {}) {
    return request(app)
      .post("/products")
      .set("Cookie", cookie)
      .send({ sku: "A-1", name: "Flour", unit: "kg", ...fields });
  }

  describe("POST /products", () => {
    it.each(["pcs", "kg", "m", "l"])(
      "creates a Product with the unit %s",
      async (unit) => {
        const response = await postProduct({ unit });

        expect(response.status).toBe(201);
        expect(response.body).toEqual({
          id: expect.any(Number),
          sku: "A-1",
          name: "Flour",
          unit,
        });
      },
    );

    it.each([
      ["trims and converts to upper case", " \tab-1\n", "AB-1"],
      ["accepts every allowed kind of character in", "aZ09._-/", "AZ09._-/"],
      ["accepts 1 character in", "x", "X"],
      ["accepts 64 characters in", "a".repeat(64), "A".repeat(64)],
      [
        "accepts 64 characters after trimming in",
        ` ${"a".repeat(64)} `,
        "A".repeat(64),
      ],
    ])("%s a SKU", async (_case, sku, expected) => {
      const response = await postProduct({ sku });

      expect(response.status).toBe(201);
      expect(response.body.sku).toBe(expected);
    });

    it.each([
      ["trims", "  Rye flour ", "Rye flour"],
      ["accepts any language in", "Борошно житнє 小麦", "Борошно житнє 小麦"],
      ["accepts 1 character in", "x", "x"],
      ["accepts 200 characters in", "a".repeat(200), "a".repeat(200)],
      [
        "counts Unicode code points in",
        "\u{1F35E}".repeat(200),
        "\u{1F35E}".repeat(200),
      ],
    ])("%s a name", async (_case, name, expected) => {
      const response = await postProduct({ name });

      expect(response.status).toBe(201);
      expect(response.body.name).toBe(expected);
    });

    it("ignores unknown fields", async () => {
      const response = await postProduct({ id: 77, stockBalance: 5 });

      expect(response.status).toBe(201);
      expect(response.body).toEqual({
        id: expect.any(Number),
        sku: "A-1",
        name: "Flour",
        unit: "kg",
      });
      expect(response.body.id).not.toBe(77);
    });

    it.each([
      ["a missing SKU", { sku: undefined }],
      ["a non-string SKU", { sku: 42 }],
      ["an empty SKU", { sku: "" }],
      ["a SKU of spaces", { sku: "   " }],
      ["a SKU with 65 characters", { sku: "a".repeat(65) }],
      ["a SKU with an inner space", { sku: "A 1" }],
      ["a SKU with a Cyrillic letter", { sku: "\u0410-1" }],
      ["a SKU with ß", { sku: "a\u00df" }],
      ["a SKU with ı", { sku: "a\u0131" }],
      ["a missing name", { name: undefined }],
      ["a non-string name", { name: null }],
      ["an empty name", { name: "" }],
      ["a name of spaces", { name: "   " }],
      ["a name with 201 characters", { name: "a".repeat(201) }],
      ["a name with 201 code points", { name: "\u{1F35E}".repeat(201) }],
      ["a missing unit", { unit: undefined }],
      ["a non-string unit", { unit: ["kg"] }],
      ["an unknown unit", { unit: "g" }],
      ["a unit in upper case", { unit: "KG" }],
      ["a unit with spaces", { unit: " kg " }],
      ["a unit named as an object property", { unit: "constructor" }],
    ])("rejects %s", async (_case, fields) => {
      const response = await postProduct(fields);

      expect(response.status).toBe(400);
      expect(response.body).toEqual({ error: "invalid_request" });
    });

    it("rejects a SKU that differs from an existing one only in letter case", async () => {
      await postProduct({ sku: "AB-1" });

      const response = await postProduct({ sku: "ab-1", name: "Sugar" });

      expect(response.status).toBe(409);
      expect(response.body).toEqual({ error: "sku_taken" });
    });

    it("accepts two Products with the same name", async () => {
      const first = await postProduct({ sku: "A-1" });
      const second = await postProduct({ sku: "A-2" });

      expect(second.status).toBe(201);
      expect(second.body.name).toBe(first.body.name);
      expect(second.body.id).not.toBe(first.body.id);
    });

    it.each([
      ["malformed JSON", "application/json", '{"sku": "A-1",'],
      ["JSON null", "application/json", "null"],
      ["a JSON array", "application/json", "[]"],
      [
        "another content type",
        "text/plain",
        '{"sku":"A-1","name":"Flour","unit":"kg"}',
      ],
    ])("rejects a body with %s", async (_case, contentType, body) => {
      const response = await request(app)
        .post("/products")
        .set("Cookie", cookie)
        .set("Content-Type", contentType)
        .send(body);

      expect(response.status).toBe(400);
      expect(response.body).toEqual({ error: "invalid_request" });
    });

    it("rejects a missing body", async () => {
      const response = await request(app)
        .post("/products")
        .set("Cookie", cookie);

      expect(response.status).toBe(400);
      expect(response.body).toEqual({ error: "invalid_request" });
    });

    it("rejects a body that is too large", async () => {
      const response = await postProduct({ name: "a".repeat(200_000) });

      expect(response.status).toBe(413);
      expect(response.body).toEqual({ error: "invalid_request" });
    });

    it.each([
      ["a valid body", '{"sku":"A-1","name":"Flour","unit":"kg"}'],
      ["malformed JSON", '{"sku": "A-1",'],
      [
        "a body that is too large",
        JSON.stringify({ name: "a".repeat(200_000) }),
      ],
    ])("rejects %s without a session", async (_case, body) => {
      const response = await request(app)
        .post("/products")
        .set("Content-Type", "application/json")
        .send(body);

      expect(response.status).toBe(401);
      expect(response.body).toEqual({ error: "unauthorized" });
    });
  });

  describe("GET /products/:id", () => {
    function getProduct(id: string | number) {
      return request(app).get(`/products/${id}`).set("Cookie", cookie);
    }

    it("returns the requested Product", async () => {
      const created = await postProduct({ sku: "ab-1", name: " Flour " });
      await postProduct({ sku: "A-2", name: "Sugar" });

      const response = await getProduct(created.body.id);

      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        id: created.body.id,
        sku: "AB-1",
        name: "Flour",
        unit: "kg",
      });
    });

    it.each([
      "abc",
      "1abc",
      "1.5",
      "0",
      "-1",
      "01",
      "+1",
      "1e0",
      "%201",
      "1%0A",
      "%zz",
      "9007199254740992",
      "9".repeat(400),
    ])("rejects the id %s", async (id) => {
      await postProduct();

      const response = await getProduct(id);

      expect(response.status).toBe(400);
      expect(response.body).toEqual({ error: "invalid_request" });
    });

    it.each(["999", "9007199254740991"])(
      "reports the unknown id %s",
      async (id) => {
        await postProduct();

        const response = await getProduct(id);

        expect(response.status).toBe(404);
        expect(response.body).toEqual({ error: "product_not_found" });
      },
    );

    it.each(["1", "abc"])("rejects the id %s without a session", async (id) => {
      const response = await request(app).get(`/products/${id}`);

      expect(response.status).toBe(401);
      expect(response.body).toEqual({ error: "unauthorized" });
    });
  });
});
