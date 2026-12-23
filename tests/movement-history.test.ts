import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import type { Database } from "../src/db/client.js";
import { createUserAndSignIn } from "./support/auth.js";
import { openTestDatabase, TEST_SCRYPT_PARAMS } from "./support/db.js";

describe("GET /products/:id/movements", () => {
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

  async function createProduct(sku = "A-1"): Promise<number> {
    const response = await request(app)
      .post("/products")
      .set("Cookie", cookie)
      .send({ sku, name: "Flour", unit: "kg" });
    expect(response.status).toBe(201);
    return response.body.id;
  }

  function postMovement(
    productId: number,
    kind: "receipts" | "write-offs",
    body: object,
  ) {
    return request(app)
      .post(`/products/${productId}/${kind}`)
      .set("Cookie", cookie)
      .send(body);
  }

  async function record(
    productId: number,
    kind: "receipts" | "write-offs" = "receipts",
    body: object = { quantity: 1 },
  ) {
    const response = await postMovement(productId, kind, body);
    expect(response.status).toBe(201);
    return response.body;
  }

  function getHistory(productId: number | string, query = "") {
    return request(app)
      .get(`/products/${productId}/movements${query}`)
      .set("Cookie", cookie);
  }

  async function recordReceipts(
    productId: number,
    count: number,
  ): Promise<number[]> {
    const ids: number[] = [];
    for (let i = 0; i < count; i += 1) {
      ids.push((await record(productId)).id);
    }
    return ids;
  }

  function insertReceipts(
    productId: number,
    count: number,
    thousandths = 1000,
  ): number[] {
    const insert = db.$client.prepare(
      `INSERT INTO movements (product_id, type, quantity, user_id, created_at)
       SELECT ?, 'receipt', ?, id, 0 FROM users WHERE username = 'ivan'`,
    );
    return Array.from({ length: count }, () =>
      Number(insert.run(productId, thousandths).lastInsertRowid),
    );
  }

  function idsOf(body: { movements: { id: number }[] }): number[] {
    return body.movements.map((movement) => movement.id);
  }

  it("shows Receipts and Write-offs newest first with their authors", async () => {
    const productId = await createProduct();
    vi.useFakeTimers({
      toFake: ["Date"],
      now: new Date("2026-12-23T10:00:00.000Z"),
    });
    const receipt = await record(productId, "receipts", {
      quantity: 1.5,
      comment: "Morning delivery",
    });
    cookie = await createUserAndSignIn(db, app, "olena");
    vi.setSystemTime(new Date("2026-12-23T11:00:00.000Z"));
    const writeOff = await record(productId, "write-offs", { quantity: 0.5 });

    const response = await getHistory(productId);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      movements: [
        {
          id: writeOff.id,
          productId,
          type: "write_off",
          quantity: 0.5,
          comment: null,
          user: { id: writeOff.user.id, username: "olena" },
          createdAt: "2026-12-23T11:00:00.000Z",
        },
        {
          id: receipt.id,
          productId,
          type: "receipt",
          quantity: 1.5,
          comment: "Morning delivery",
          user: { id: receipt.user.id, username: "ivan" },
          createdAt: "2026-12-23T10:00:00.000Z",
        },
      ],
      nextBefore: null,
    });
    expect(writeOff.user.id).not.toBe(receipt.user.id);
  });

  it("contains only Movements of the requested Product", async () => {
    const flour = await createProduct("A-1");
    const sugar = await createProduct("A-2");
    const first = await record(flour);
    await record(sugar);
    const last = await record(flour);

    const response = await getHistory(flour);

    expect(response.body.movements).toEqual([last, first]);
  });

  it("returns an empty list for a Product without Movements", async () => {
    const productId = await createProduct();

    const response = await getHistory(productId);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ movements: [], nextBefore: null });
  });

  it("rejects a request without a session", async () => {
    const productId = await createProduct();

    const response = await request(app).get(
      `/products/${productId}/movements?limit=0`,
    );

    expect(response.status).toBe(401);
    expect(response.body).toEqual({ error: "unauthorized" });
  });

  it.each(["abc", "1abc", "1.5", "0", "-1", "01", "9007199254740992"])(
    "rejects the id %s",
    async (id) => {
      const response = await getHistory(id);

      expect(response.status).toBe(400);
      expect(response.body).toEqual({ error: "invalid_request" });
    },
  );

  it.each(["999", "9007199254740991"])(
    "reports the unknown id %s",
    async (id) => {
      const response = await getHistory(id);

      expect(response.status).toBe(404);
      expect(response.body).toEqual({ error: "product_not_found" });
    },
  );

  describe("limit", () => {
    it("returns 50 Movements by default", async () => {
      const productId = await createProduct();
      const ids = insertReceipts(productId, 51);

      const response = await getHistory(productId);

      expect(response.status).toBe(200);
      expect(idsOf(response.body)).toEqual(ids.slice(1).reverse());
      expect(response.body.nextBefore).toBe(ids[1]);
    });

    it.each([
      [1, recordReceipts],
      [200, insertReceipts],
    ])("accepts %d", async (limit, addReceipts) => {
      const productId = await createProduct();
      const ids = await addReceipts(productId, limit + 1);

      const response = await getHistory(productId, `?limit=${limit}`);

      expect(response.status).toBe(200);
      expect(idsOf(response.body)).toEqual(ids.slice(1).reverse());
      expect(response.body.nextBefore).toBe(ids[1]);
    });

    it.each([
      ["fewer Movements than", 2],
      ["as many Movements as", 3],
    ])(
      "gives no nextBefore when there are %s the limit",
      async (_case, count) => {
        const productId = await createProduct();
        const ids = await recordReceipts(productId, count);

        const response = await getHistory(productId, "?limit=3");

        expect(response.status).toBe(200);
        expect(idsOf(response.body)).toEqual(ids.reverse());
        expect(response.body.nextBefore).toBeNull();
      },
    );

    it.each([
      "limit=0",
      "limit=201",
      "limit=500",
      "limit=10abc",
      "limit=",
      "limit",
      "limit=1&limit=2",
      "limit=1&limit=1",
      "limit=-1",
      "limit=%2B5",
      "limit=01",
      "limit=1.5",
      "limit=1e1",
      "limit=%205",
    ])("rejects ?%s", async (query) => {
      const productId = await createProduct();

      const response = await getHistory(productId, `?${query}`);

      expect(response.status).toBe(400);
      expect(response.body).toEqual({ error: "invalid_request" });
    });
  });

  describe("before", () => {
    it("returns only Movements with a smaller id", async () => {
      const productId = await createProduct();
      const [first, second, third] = await recordReceipts(productId, 3);

      const response = await getHistory(productId, `?before=${third}`);

      expect(response.status).toBe(200);
      expect(idsOf(response.body)).toEqual([second, first]);
      expect(response.body.nextBefore).toBeNull();
    });

    it("accepts the id of a Movement of another Product", async () => {
      const flour = await createProduct("A-1");
      const sugar = await createProduct("A-2");
      const [older] = await recordReceipts(flour, 1);
      const [other] = await recordReceipts(sugar, 1);
      await recordReceipts(flour, 1);

      const response = await getHistory(flour, `?before=${other}`);

      expect(response.status).toBe(200);
      expect(idsOf(response.body)).toEqual([older]);
    });

    it("accepts an id that no Movement has", async () => {
      const productId = await createProduct();
      const ids = await recordReceipts(productId, 2);

      const response = await getHistory(productId, "?before=9007199254740991");

      expect(response.status).toBe(200);
      expect(idsOf(response.body)).toEqual(ids.reverse());
    });

    it("returns an empty list when there are no older Movements", async () => {
      const productId = await createProduct();
      const [oldest] = await recordReceipts(productId, 2);

      const response = await getHistory(productId, `?before=${oldest}`);

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ movements: [], nextBefore: null });
    });

    it.each([
      "before=0",
      "before=-1",
      "before=01",
      "before=1.5",
      "before=10abc",
      "before=abc",
      "before=",
      "before",
      "before=1&before=2",
      "before=1&before=1",
      "before=%205",
      "before=9007199254740992",
    ])("rejects ?%s", async (query) => {
      const productId = await createProduct();

      const response = await getHistory(productId, `?${query}`);

      expect(response.status).toBe(400);
      expect(response.body).toEqual({ error: "invalid_request" });
    });

    it("reads the history once through nextBefore while new Movements are recorded", async () => {
      const flour = await createProduct("A-1");
      const sugar = await createProduct("A-2");
      const existing: number[] = [];
      for (let i = 0; i < 5; i += 1) {
        existing.push((await record(flour)).id);
        await record(sugar);
      }

      const first = await getHistory(flour, "?limit=2");
      const added = [(await record(flour)).id];
      const second = await getHistory(
        flour,
        `?limit=2&before=${first.body.nextBefore}`,
      );
      added.push((await record(flour, "write-offs")).id);
      const third = await getHistory(
        flour,
        `?limit=2&before=${second.body.nextBefore}`,
      );

      expect(idsOf(first.body)).toEqual([existing[4], existing[3]]);
      expect(idsOf(second.body)).toEqual([existing[2], existing[1]]);
      expect(idsOf(third.body)).toEqual([existing[0]]);
      expect(third.body.nextBefore).toBeNull();

      const again = await getHistory(flour);
      expect(idsOf(again.body)).toEqual([...existing, ...added].reverse());
    });
  });

  it.each(["limit=0", "limit=", "before=0", "before=1&before=2"])(
    "rejects ?%s for an unknown Product as invalid",
    async (query) => {
      const response = await getHistory(999, `?${query}`);

      expect(response.status).toBe(400);
      expect(response.body).toEqual({ error: "invalid_request" });
    },
  );

  it("returns accepted quantities unchanged for both types", async () => {
    const quantities = [0.001, 1.001, 1.005, 2.355, 999999.999, 1000000];
    const productId = await createProduct();
    for (const quantity of quantities) {
      await record(productId, "receipts", { quantity });
      await record(productId, "write-offs", { quantity });
    }

    const response = await getHistory(productId);

    expect(
      response.body.movements.map(
        ({ type, quantity }: { type: string; quantity: number }) => [
          type,
          quantity,
        ],
      ),
    ).toEqual([
      ["write_off", 1000000],
      ["receipt", 1000000],
      ["write_off", 999999.999],
      ["receipt", 999999.999],
      ["write_off", 2.355],
      ["receipt", 2.355],
      ["write_off", 1.005],
      ["receipt", 1.005],
      ["write_off", 1.001],
      ["receipt", 1.001],
      ["write_off", 0.001],
      ["receipt", 0.001],
    ]);
  });

  it("does not contain rejected Receipts and Write-offs", async () => {
    const productId = await createProduct();
    insertReceipts(productId, 1, 1_000_000_000_000);
    const before = await getHistory(productId);
    expect(before.body.movements).toHaveLength(1);

    const overLimit = await postMovement(productId, "receipts", {
      quantity: 0.001,
    });
    const invalid = await postMovement(productId, "receipts", {
      quantity: 1.2345,
    });
    const other = await createProduct("A-2");
    const insufficient = await postMovement(other, "write-offs", {
      quantity: 1,
    });

    expect(overLimit.status).toBe(409);
    expect(overLimit.body).toEqual({ error: "stock_balance_limit_exceeded" });
    expect(invalid.status).toBe(400);
    expect(insufficient.status).toBe(409);
    expect(insufficient.body).toEqual({
      error: "insufficient_stock",
      stockBalance: 0,
    });
    expect((await getHistory(productId)).body).toEqual(before.body);
    expect((await getHistory(other)).body.movements).toEqual([]);
    const balances = await request(app)
      .get("/stock-balances")
      .set("Cookie", cookie);
    expect(balances.body.stockBalances).toMatchObject([
      { productId, stockBalance: 1_000_000_000 },
      { productId: other, stockBalance: 0 },
    ]);
  });

  it("sorts by id when times are equal or the clock goes back", async () => {
    const productId = await createProduct();
    const now = Date.now();
    vi.useFakeTimers({ toFake: ["Date"], now: now + 60_000 });
    const first = await record(productId);
    const second = await record(productId);
    vi.setSystemTime(now + 30_000);
    const third = await record(productId);
    expect(second.createdAt).toBe(first.createdAt);
    expect(third.createdAt < second.createdAt).toBe(true);

    const response = await getHistory(productId);

    expect(response.body.movements).toEqual([third, second, first]);
  });

  it.each(["foo=1", "Limit=0", "limit[]=1", "before[]=1"])(
    "ignores the unknown parameter in ?%s",
    async (query) => {
      const productId = await createProduct();
      const ids = await recordReceipts(productId, 2);

      const response = await getHistory(productId, `?${query}`);

      expect(response.status).toBe(200);
      expect(idsOf(response.body)).toEqual(ids.reverse());
      expect(response.body.nextBefore).toBeNull();
    },
  );
});
