import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import type { Database } from "../src/db/client.js";
import { createUserAndSignIn } from "./support/auth.js";
import { openTestDatabase, TEST_SCRYPT_PARAMS } from "./support/db.js";

describe("GET /stock-balances", () => {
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

  async function createProduct(sku: string): Promise<number> {
    const response = await request(app)
      .post("/products")
      .set("Cookie", cookie)
      .send({ sku, name: "Flour", unit: "kg" });
    expect(response.status).toBe(201);
    return response.body.id;
  }

  async function postReceipt(productId: number, quantity: number) {
    const response = await request(app)
      .post(`/products/${productId}/receipts`)
      .set("Cookie", cookie)
      .send({ quantity });
    expect(response.status).toBe(201);
  }

  function getStockBalances() {
    return request(app).get("/stock-balances").set("Cookie", cookie);
  }

  it("returns an empty list without Products", async () => {
    const response = await getStockBalances();

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ stockBalances: [] });
  });

  it("lists Products without Movements with 0, sorted by SKU in character order", async () => {
    const second = await createProduct("A-2");
    const first = await createProduct("A-10");

    const response = await getStockBalances();

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      stockBalances: [
        {
          productId: first,
          sku: "A-10",
          name: "Flour",
          unit: "kg",
          stockBalance: 0,
        },
        {
          productId: second,
          sku: "A-2",
          name: "Flour",
          unit: "kg",
          stockBalance: 0,
        },
      ],
    });
  });

  it("adds Receipts exactly and separately for each Product", async () => {
    const flour = await createProduct("A-1");
    const sugar = await createProduct("A-2");
    await postReceipt(flour, 0.1);
    await postReceipt(sugar, 5);
    await postReceipt(flour, 0.2);

    const response = await getStockBalances();

    expect(response.body.stockBalances).toMatchObject([
      { productId: flour, stockBalance: 0.3 },
      { productId: sugar, stockBalance: 5 },
    ]);
  });

  it("rejects a request without a session", async () => {
    const response = await request(app).get("/stock-balances");

    expect(response.status).toBe(401);
    expect(response.body).toEqual({ error: "unauthorized" });
  });
});
