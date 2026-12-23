import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import type { Database } from "../src/db/client.js";
import { createUserAndSignIn } from "./support/auth.js";
import { openTestDatabase, TEST_SCRYPT_PARAMS } from "./support/db.js";

describe("POST /products/:id/write-offs", () => {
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

  async function createProduct(unit = "kg", sku = "A-1"): Promise<number> {
    const response = await request(app)
      .post("/products")
      .set("Cookie", cookie)
      .send({ sku, name: "Flour", unit });
    expect(response.status).toBe(201);
    return response.body.id;
  }

  async function receive(productId: number, quantity: number) {
    const response = await request(app)
      .post(`/products/${productId}/receipts`)
      .set("Cookie", cookie)
      .send({ quantity });
    expect(response.status).toBe(201);
  }

  function postWriteOff(productId: number | string, body: object) {
    return request(app)
      .post(`/products/${productId}/write-offs`)
      .set("Cookie", cookie)
      .send(body);
  }

  function postRawBody(
    productId: number | string,
    body: string,
    contentType = "application/json",
  ) {
    return request(app)
      .post(`/products/${productId}/write-offs`)
      .set("Cookie", cookie)
      .set("Content-Type", contentType)
      .send(body);
  }

  function insertMovement(
    productId: number,
    type: "receipt" | "write_off",
    thousandths: number,
  ) {
    db.$client
      .prepare(
        `INSERT INTO movements (product_id, type, quantity, user_id, created_at)
         SELECT ?, ?, ?, id, 0 FROM users`,
      )
      .run(productId, type, thousandths);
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

  it("records a Write-off by the session User at the server time", async () => {
    const productId = await createProduct();
    await receive(productId, 5);
    vi.useFakeTimers({
      toFake: ["Date"],
      now: Date.now() + 60_000,
    });
    const now = new Date().toISOString();

    const response = await postWriteOff(productId, {
      quantity: 1.5,
      type: "receipt",
      user: { id: 99, username: "olena" },
      userId: 99,
      createdAt: "2020-01-01T00:00:00.000Z",
    });

    expect(response.status).toBe(201);
    expect(response.body).toEqual({
      id: expect.any(Number),
      productId,
      type: "write_off",
      quantity: 1.5,
      comment: null,
      user: { id: expect.any(Number), username: "ivan" },
      createdAt: now,
    });
    const me = await request(app).get("/auth/me").set("Cookie", cookie);
    expect(response.body.user).toEqual(me.body);
    expect(await getStockBalance(productId)).toBe(3.5);
  });

  describe("Stock Balance", () => {
    it("rejects a Write-off that is 0.001 larger than the Stock Balance", async () => {
      const productId = await createProduct();
      await receive(productId, 1.5);

      const response = await postWriteOff(productId, { quantity: 1.501 });

      expect(response.status).toBe(409);
      expect(response.body).toEqual({
        error: "insufficient_stock",
        stockBalance: 1.5,
      });
      expect(await getStockBalance(productId)).toBe(1.5);
    });

    it("accepts a Write-off of the full Stock Balance and still lists the Product", async () => {
      const productId = await createProduct();
      await receive(productId, 0.1);
      await receive(productId, 0.2);

      const response = await postWriteOff(productId, { quantity: 0.3 });

      expect(response.status).toBe(201);
      expect(await getStockBalance(productId)).toBe(0);
    });

    it("reports 0 for a Product without Movements", async () => {
      const productId = await createProduct();

      const response = await postWriteOff(productId, { quantity: 0.001 });

      expect(response.status).toBe(409);
      expect(response.body).toEqual({
        error: "insufficient_stock",
        stockBalance: 0,
      });
      expect(await getStockBalance(productId)).toBe(0);
    });

    it("applies the same rule to a corrective Write-off", async () => {
      const productId = await createProduct();
      await receive(productId, 10);
      await postWriteOff(productId, { quantity: 4 });

      const rejected = await postWriteOff(productId, {
        quantity: 10,
        comment: "Correction of a wrong Receipt",
      });

      expect(rejected.status).toBe(409);
      expect(rejected.body).toEqual({
        error: "insufficient_stock",
        stockBalance: 6,
      });
      expect(await getStockBalance(productId)).toBe(6);

      const accepted = await postWriteOff(productId, {
        quantity: 6,
        comment: "Correction of a wrong Receipt",
      });

      expect(accepted.status).toBe(201);
      expect(await getStockBalance(productId)).toBe(0);
    });

    it("does not use the Stock Balance of another Product", async () => {
      const flour = await createProduct("kg", "A-1");
      const sugar = await createProduct("kg", "A-2");
      await receive(flour, 5);

      const response = await postWriteOff(sugar, { quantity: 1 });

      expect(response.status).toBe(409);
      expect(response.body).toEqual({
        error: "insufficient_stock",
        stockBalance: 0,
      });
      expect(await getStockBalance(flour)).toBe(5);
    });

    it("accepts a Write-off at the maximum Stock Balance", async () => {
      const productId = await createProduct();
      insertMovement(productId, "receipt", 1_000_000_000_000);

      const response = await postWriteOff(productId, { quantity: 0.001 });

      expect(response.status).toBe(201);
      expect(await getStockBalance(productId)).toBe(999_999_999.999);
    });

    it("stays exact when both totals exceed Number.MAX_SAFE_INTEGER thousandths", async () => {
      const productId = await createProduct();
      insertMovement(productId, "receipt", Number.MAX_SAFE_INTEGER);
      insertMovement(productId, "receipt", 1002);
      insertMovement(productId, "write_off", Number.MAX_SAFE_INTEGER);
      insertMovement(productId, "write_off", 1);
      expect(await getStockBalance(productId)).toBe(1.001);

      const rejected = await postWriteOff(productId, { quantity: 1.002 });

      expect(rejected.status).toBe(409);
      expect(rejected.body).toEqual({
        error: "insufficient_stock",
        stockBalance: 1.001,
      });

      const accepted = await postWriteOff(productId, { quantity: 1.001 });

      expect(accepted.status).toBe(201);
      expect(await getStockBalance(productId)).toBe(0);
    });
  });

  describe("quantity", () => {
    it.each([0.001, 1.001, 1.005, 2.355, 999999.999, 1000000])(
      "accepts %d kg and returns it unchanged",
      async (quantity) => {
        const productId = await createProduct();
        await receive(productId, quantity);

        const response = await postWriteOff(productId, { quantity });

        expect(response.status).toBe(201);
        expect(response.body.quantity).toBe(quantity);
        expect(await getStockBalance(productId)).toBe(0);
      },
    );

    it.each(["2", "2.0"])("accepts %s pcs", async (quantity) => {
      const productId = await createProduct("pcs");
      await receive(productId, 5);

      const response = await postRawBody(productId, `{"quantity":${quantity}}`);

      expect(response.status).toBe(201);
      expect(response.body.quantity).toBe(2);
      expect(await getStockBalance(productId)).toBe(3);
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
      '"1.5"',
      "null",
    ])("rejects the quantity %s", async (quantity) => {
      const productId = await createProduct();
      await receive(productId, 5);

      const response = await postRawBody(productId, `{"quantity":${quantity}}`);

      expect(response.status).toBe(400);
      expect(response.body).toEqual({ error: "invalid_request" });
      expect(await getStockBalance(productId)).toBe(5);
    });

    it("rejects a missing quantity", async () => {
      const productId = await createProduct();
      await receive(productId, 5);

      const response = await postWriteOff(productId, { comment: "Sale" });

      expect(response.status).toBe(400);
      expect(response.body).toEqual({ error: "invalid_request" });
      expect(await getStockBalance(productId)).toBe(5);
    });

    it.each([
      ["within", 5],
      ["above", 1],
    ])(
      "rejects 1.5 pcs as invalid when it is %s the Stock Balance",
      async (_case, stockBalance) => {
        const productId = await createProduct("pcs");
        await receive(productId, stockBalance);

        const response = await postWriteOff(productId, { quantity: 1.5 });

        expect(response.status).toBe(400);
        expect(response.body).toEqual({ error: "invalid_request" });
        expect(await getStockBalance(productId)).toBe(stockBalance);
      },
    );

    it("rejects 1.5 for an unknown Product as an unknown Product", async () => {
      const response = await postWriteOff(999, { quantity: 1.5 });

      expect(response.status).toBe(404);
      expect(response.body).toEqual({ error: "product_not_found" });
    });

    it("rejects an invalid body for an unknown Product as invalid", async () => {
      const response = await postWriteOff(999, { quantity: 1.2345 });

      expect(response.status).toBe(400);
      expect(response.body).toEqual({ error: "invalid_request" });
    });
  });

  it("shows the second User as the author of their Write-off", async () => {
    const productId = await createProduct();
    await receive(productId, 5);
    const first = await postWriteOff(productId, { quantity: 1 });
    cookie = await createUserAndSignIn(db, app, "olena");

    const second = await postWriteOff(productId, { quantity: 1 });

    expect(second.status).toBe(201);
    expect(second.body.user.username).toBe("olena");
    expect(second.body.user.id).not.toBe(first.body.user.id);
  });

  describe("comment", () => {
    it.each([
      ["trims", " \tSale 7\n", "Sale 7"],
      ["returns null for an absent", undefined, null],
      ["returns null for a null", null, null],
      ["returns null for an empty", "", null],
      ["returns null for a blank", " \t\n ", null],
      [
        "accepts 500 code points in a",
        "\u{1F35E}".repeat(500),
        "\u{1F35E}".repeat(500),
      ],
    ])("%s comment", async (_case, comment, expected) => {
      const productId = await createProduct();
      await receive(productId, 5);

      const response = await postWriteOff(productId, { quantity: 1, comment });

      expect(response.status).toBe(201);
      expect(response.body.comment).toBe(expected);
    });

    it.each([
      ["501 characters", "a".repeat(501)],
      ["a number", 42],
    ])("rejects a comment with %s", async (_case, comment) => {
      const productId = await createProduct();
      await receive(productId, 5);

      const response = await postWriteOff(productId, { quantity: 1, comment });

      expect(response.status).toBe(400);
      expect(response.body).toEqual({ error: "invalid_request" });
      expect(await getStockBalance(productId)).toBe(5);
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
      await receive(productId, 5);

      const response = await request(app)
        .post(`/products/${productId}/write-offs`)
        .set("Content-Type", "application/json")
        .send(body);

      expect(response.status).toBe(401);
      expect(response.body).toEqual({ error: "unauthorized" });
      expect(await getStockBalance(productId)).toBe(5);
    });

    it.each([
      ["malformed JSON", "application/json", '{"quantity": 1,'],
      ["JSON null", "application/json", "null"],
      ["a JSON array", "application/json", '[{"quantity":1}]'],
      ["another content type", "text/plain", '{"quantity":1}'],
    ])("rejects a body with %s", async (_case, contentType, body) => {
      const productId = await createProduct();
      await receive(productId, 5);

      const response = await postRawBody(productId, body, contentType);

      expect(response.status).toBe(400);
      expect(response.body).toEqual({ error: "invalid_request" });
      expect(await getStockBalance(productId)).toBe(5);
    });

    it("rejects a missing body", async () => {
      const productId = await createProduct();
      await receive(productId, 5);

      const response = await request(app)
        .post(`/products/${productId}/write-offs`)
        .set("Cookie", cookie);

      expect(response.status).toBe(400);
      expect(response.body).toEqual({ error: "invalid_request" });
      expect(await getStockBalance(productId)).toBe(5);
    });

    it.each(["1", "abc"])(
      "rejects a body that is too large for the id %s",
      async (id) => {
        const productId = await createProduct();
        await receive(productId, 5);

        const response = await postRawBody(id, tooLarge);

        expect(response.status).toBe(413);
        expect(response.body).toEqual({ error: "invalid_request" });
        expect(await getStockBalance(productId)).toBe(5);
      },
    );

    it.each(["abc", "1abc", "1.5", "0", "-1", "01", "9007199254740992"])(
      "rejects the id %s",
      async (id) => {
        const productId = await createProduct();
        await receive(productId, 5);

        const response = await postWriteOff(id, { quantity: 1 });

        expect(response.status).toBe(400);
        expect(response.body).toEqual({ error: "invalid_request" });
        expect(await getStockBalance(productId)).toBe(5);
      },
    );

    it.each(["999", "9007199254740991"])(
      "reports the unknown id %s",
      async (id) => {
        const response = await postWriteOff(id, { quantity: 1 });

        expect(response.status).toBe(404);
        expect(response.body).toEqual({ error: "product_not_found" });
      },
    );
  });
});
