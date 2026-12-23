import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import type { Database } from "../src/db/client.js";
import { createUserAndSignIn } from "./support/auth.js";
import { openTestDatabase, TEST_SCRYPT_PARAMS } from "./support/db.js";

describe("POST /products/:id/receipts", () => {
  let db: Database;
  let app: ReturnType<typeof createApp>;
  let cookie: string;

  beforeEach(async () => {
    db = openTestDatabase();
    app = createApp({ db, scryptParams: TEST_SCRYPT_PARAMS });
    cookie = await createUserAndSignIn(db, app);
  });

  afterEach(() => {
    vi.useRealTimers();
    db.$client.close();
  });

  async function createProduct(unit = "kg"): Promise<number> {
    const response = await request(app)
      .post("/products")
      .set("Cookie", cookie)
      .send({ sku: "A-1", name: "Flour", unit });
    expect(response.status).toBe(201);
    return response.body.id;
  }

  function postReceipt(productId: number | string, body: object) {
    return request(app)
      .post(`/products/${productId}/receipts`)
      .set("Cookie", cookie)
      .send(body);
  }

  async function getStockBalance(productId: number): Promise<number> {
    const response = await request(app)
      .get("/stock-balances")
      .set("Cookie", cookie);
    expect(response.status).toBe(200);
    return response.body.stockBalances.find(
      (row: { productId: number }) => row.productId === productId,
    ).stockBalance;
  }

  it("records a Receipt by the session User at the server time", async () => {
    const productId = await createProduct();
    vi.useFakeTimers({
      toFake: ["Date"],
      now: Date.now() + 60_000,
    });
    const now = new Date().toISOString();

    const response = await postReceipt(productId, {
      quantity: 1.5,
      type: "write_off",
      user: { id: 99, username: "olena" },
      userId: 99,
      createdAt: "2020-01-01T00:00:00.000Z",
    });

    expect(response.status).toBe(201);
    expect(response.body).toEqual({
      id: expect.any(Number),
      productId,
      type: "receipt",
      quantity: 1.5,
      comment: null,
      user: { id: expect.any(Number), username: "ivan" },
      createdAt: now,
    });
    const me = await request(app).get("/auth/me").set("Cookie", cookie);
    expect(response.body.user).toEqual(me.body);
    expect(await getStockBalance(productId)).toBe(1.5);
  });

  it("shows the second User as the author of their Receipt", async () => {
    const productId = await createProduct();
    const first = await postReceipt(productId, { quantity: 1 });
    cookie = await createUserAndSignIn(db, app, "olena");

    const second = await postReceipt(productId, { quantity: 1 });

    expect(second.status).toBe(201);
    expect(second.body.user.username).toBe("olena");
    expect(second.body.user.id).not.toBe(first.body.user.id);
  });

  describe("quantity", () => {
    function postRawBody(productId: number | string, body: string) {
      return request(app)
        .post(`/products/${productId}/receipts`)
        .set("Cookie", cookie)
        .set("Content-Type", "application/json")
        .send(body);
    }

    it.each([0.001, 1.001, 1.005, 2.355, 999999.999, 1000000])(
      "accepts %d kg and returns it unchanged",
      async (quantity) => {
        const productId = await createProduct("kg");

        const response = await postReceipt(productId, { quantity });

        expect(response.status).toBe(201);
        expect(response.body.quantity).toBe(quantity);
        expect(await getStockBalance(productId)).toBe(quantity);
      },
    );

    it.each(["2", "2.0"])("accepts %s pcs", async (quantity) => {
      const productId = await createProduct("pcs");

      const response = await postRawBody(productId, `{"quantity":${quantity}}`);

      expect(response.status).toBe(201);
      expect(response.body.quantity).toBe(2);
      expect(await getStockBalance(productId)).toBe(2);
    });

    it.each([
      "0",
      "-1",
      "0.0001",
      "1.2345",
      "1.0005",
      "1.0010000000000001",
      "1e-7",
      "1000000.001",
      "1e400",
      '"1.5"',
      "null",
      "true",
      "[1]",
    ])("rejects the quantity %s", async (quantity) => {
      const productId = await createProduct("kg");
      await postReceipt(productId, { quantity: 5 });

      const response = await postRawBody(productId, `{"quantity":${quantity}}`);

      expect(response.status).toBe(400);
      expect(response.body).toEqual({ error: "invalid_request" });
      expect(await getStockBalance(productId)).toBe(5);
    });

    it("rejects a missing quantity", async () => {
      const productId = await createProduct();

      const response = await postReceipt(productId, { comment: "Delivery" });

      expect(response.status).toBe(400);
      expect(response.body).toEqual({ error: "invalid_request" });
      expect(await getStockBalance(productId)).toBe(0);
    });

    it("rejects 1.5 pcs", async () => {
      const productId = await createProduct("pcs");
      await postReceipt(productId, { quantity: 5 });

      const response = await postReceipt(productId, { quantity: 1.5 });

      expect(response.status).toBe(400);
      expect(response.body).toEqual({ error: "invalid_request" });
      expect(await getStockBalance(productId)).toBe(5);
    });

    it("rejects 1.5 for an unknown Product as an unknown Product", async () => {
      const response = await postReceipt(999, { quantity: 1.5 });

      expect(response.status).toBe(404);
      expect(response.body).toEqual({ error: "product_not_found" });
    });

    it("rejects an invalid body for an unknown Product as invalid", async () => {
      const response = await postReceipt(999, { quantity: 1.2345 });

      expect(response.status).toBe(400);
      expect(response.body).toEqual({ error: "invalid_request" });
    });
  });

  describe("comment", () => {
    it.each([
      ["trims", " \tDelivery 7\n", "Delivery 7"],
      ["returns null for an absent", undefined, null],
      ["returns null for a null", null, null],
      ["returns null for an empty", "", null],
      ["returns null for a blank", " \t\n ", null],
      ["accepts 500 characters in a", "a".repeat(500), "a".repeat(500)],
      [
        "accepts 500 characters after trimming in a",
        ` ${"a".repeat(500)} `,
        "a".repeat(500),
      ],
      [
        "counts Unicode code points in a",
        "\u{1F35E}".repeat(500),
        "\u{1F35E}".repeat(500),
      ],
    ])("%s comment", async (_case, comment, expected) => {
      const productId = await createProduct();

      const response = await postReceipt(productId, { quantity: 1, comment });

      expect(response.status).toBe(201);
      expect(response.body.comment).toBe(expected);
    });

    it.each([
      ["501 characters", "a".repeat(501)],
      ["501 code points", "\u{1F35E}".repeat(501)],
      ["a number", 42],
      ["a boolean", false],
      ["an array", ["Delivery"]],
      ["an object", {}],
    ])("rejects a comment with %s", async (_case, comment) => {
      const productId = await createProduct();

      const response = await postReceipt(productId, { quantity: 1, comment });

      expect(response.status).toBe(400);
      expect(response.body).toEqual({ error: "invalid_request" });
      expect(await getStockBalance(productId)).toBe(0);
    });
  });

  describe("maximum Stock Balance", () => {
    function insertReceipt(productId: number, thousandths: number) {
      db.$client
        .prepare(
          `INSERT INTO movements (product_id, type, quantity, user_id, created_at)
           SELECT ?, 'receipt', ?, id, 0 FROM users`,
        )
        .run(productId, thousandths);
    }

    it("accepts a Receipt to exactly the maximum", async () => {
      const productId = await createProduct();
      insertReceipt(productId, 999_999_999_000);

      const response = await postReceipt(productId, { quantity: 1 });

      expect(response.status).toBe(201);
      expect(await getStockBalance(productId)).toBe(1_000_000_000);
    });

    it("rejects a Receipt that exceeds the maximum by 0.001", async () => {
      const productId = await createProduct();
      insertReceipt(productId, 999_999_999_000);

      const response = await postReceipt(productId, { quantity: 1.001 });

      expect(response.status).toBe(409);
      expect(response.body).toEqual({ error: "stock_balance_limit_exceeded" });
      expect(await getStockBalance(productId)).toBe(999_999_999);
    });

    it("rejects 1.5 pcs as invalid when it also exceeds the maximum", async () => {
      const productId = await createProduct("pcs");
      insertReceipt(productId, 1_000_000_000_000);

      const response = await postReceipt(productId, { quantity: 1.5 });

      expect(response.status).toBe(400);
      expect(response.body).toEqual({ error: "invalid_request" });
    });

    it("does not count the Stock Balance of another Product", async () => {
      const full = await createProduct();
      insertReceipt(full, 1_000_000_000_000);
      const other = await request(app)
        .post("/products")
        .set("Cookie", cookie)
        .send({ sku: "A-2", name: "Sugar", unit: "kg" });

      const response = await postReceipt(other.body.id, { quantity: 1 });

      expect(response.status).toBe(201);
    });
  });

  describe("access and errors", () => {
    const tooLarge = JSON.stringify({
      quantity: 1,
      comment: "a".repeat(200_000),
    });

    it.each([
      ["a valid body", '{"quantity":1}'],
      ["malformed JSON", '{"quantity": 1,'],
      ["a body that is too large", tooLarge],
    ])("rejects %s without a session", async (_case, body) => {
      const productId = await createProduct();

      const response = await request(app)
        .post(`/products/${productId}/receipts`)
        .set("Content-Type", "application/json")
        .send(body);

      expect(response.status).toBe(401);
      expect(response.body).toEqual({ error: "unauthorized" });
      expect(await getStockBalance(productId)).toBe(0);
    });

    it.each([
      ["malformed JSON", "application/json", '{"quantity": 1,'],
      ["JSON null", "application/json", "null"],
      ["a JSON array", "application/json", '[{"quantity":1}]'],
      ["another content type", "text/plain", '{"quantity":1}'],
    ])("rejects a body with %s", async (_case, contentType, body) => {
      const productId = await createProduct();

      const response = await request(app)
        .post(`/products/${productId}/receipts`)
        .set("Cookie", cookie)
        .set("Content-Type", contentType)
        .send(body);

      expect(response.status).toBe(400);
      expect(response.body).toEqual({ error: "invalid_request" });
      expect(await getStockBalance(productId)).toBe(0);
    });

    it("rejects a missing body", async () => {
      const productId = await createProduct();

      const response = await request(app)
        .post(`/products/${productId}/receipts`)
        .set("Cookie", cookie);

      expect(response.status).toBe(400);
      expect(response.body).toEqual({ error: "invalid_request" });
    });

    it.each(["1", "abc"])(
      "rejects a body that is too large for the id %s",
      async (id) => {
        await createProduct();

        const response = await request(app)
          .post(`/products/${id}/receipts`)
          .set("Cookie", cookie)
          .set("Content-Type", "application/json")
          .send(tooLarge);

        expect(response.status).toBe(413);
        expect(response.body).toEqual({ error: "invalid_request" });
      },
    );

    it.each(["abc", "1abc", "1.5", "0", "-1", "01", "9007199254740992"])(
      "rejects the id %s",
      async (id) => {
        const productId = await createProduct();

        const response = await postReceipt(id, { quantity: 1 });

        expect(response.status).toBe(400);
        expect(response.body).toEqual({ error: "invalid_request" });
        expect(await getStockBalance(productId)).toBe(0);
      },
    );

    it.each(["999", "9007199254740991"])(
      "reports the unknown id %s",
      async (id) => {
        const response = await postReceipt(id, { quantity: 1 });

        expect(response.status).toBe(404);
        expect(response.body).toEqual({ error: "product_not_found" });
      },
    );
  });
});
