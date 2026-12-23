import request, { type Response, type Test } from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import type { Database } from "../src/db/client.js";
import { createUserAndSignIn } from "./support/auth.js";
import { TEST_SCRYPT_PARAMS } from "./support/db.js";
import {
  createServerEnvironment,
  probeHealth,
  waitUntilBlocked,
  type TestServer,
} from "./support/servers.js";

const REQUEST_LIMIT_MS = 15_000;
const HOOK_LIMIT_MS = 40_000;

describe(
  "Product changes in separate server processes",
  { timeout: 60_000 },
  () => {
    let environment: ReturnType<typeof createServerEnvironment>;
    let db: Database;
    let cookie: string;
    let server: TestServer;

    beforeEach(async () => {
      environment = createServerEnvironment();
      db = environment.openDatabase();
      const app = createApp({ db, scryptParams: TEST_SCRYPT_PARAMS });
      cookie = await createUserAndSignIn(db, app);
      const [started] = await environment.startServers(1);
      if (started === undefined) {
        throw new Error("No server was started");
      }
      server = started;
    }, HOOK_LIMIT_MS);

    afterEach(() => environment.dispose(), HOOK_LIMIT_MS);

    function authorized(test: Test) {
      return test.set("Cookie", cookie).timeout(REQUEST_LIMIT_MS);
    }

    function track(test: Test) {
      let isAnswered = false;
      const markAnswered = () => {
        isAnswered = true;
      };
      const response: Promise<Response> = test.then((result) => result);
      response.then(markAnswered, markAnswered);
      return { response, isAnswered: () => isAnswered };
    }

    async function createProduct(): Promise<number> {
      const response = await authorized(
        request(server.url).post("/products"),
      ).send({ sku: "A-1", name: "Flour", unit: "kg" });
      expect(response.status).toBe(201);
      return response.body.id;
    }

    async function read(path: string) {
      const response = await authorized(request(server.url).get(path));
      expect(response.status).toBe(200);
      return response.body;
    }

    async function commitWhileWaiting(pending: ReturnType<typeof track>) {
      await waitUntilBlocked(server);
      expect(server.isRunning()).toBe(true);
      expect(pending.isAnswered()).toBe(false);
      db.$client.exec("COMMIT");
      return pending.response;
    }

    it("rejects a new unit when the first Movement is committed while the request waits", async () => {
      const id = await createProduct();
      db.$client.exec("BEGIN IMMEDIATE");
      db.$client
        .prepare(
          `INSERT INTO movements (product_id, type, quantity, user_id, created_at)
           SELECT ?, 'receipt', 1500, id, 0 FROM users`,
        )
        .run(id);

      const change = track(
        authorized(request(server.url).patch(`/products/${id}`)).send({
          name: "Sugar",
          sku: "B-2",
          unit: "pcs",
        }),
      );
      const response = await commitWhileWaiting(change);

      expect(response.status).toBe(409);
      expect(response.body).toEqual({ error: "unit_locked" });
      expect(await probeHealth(server)).toBe(200);
      expect(await read(`/products/${id}`)).toEqual({
        id,
        sku: "A-1",
        name: "Flour",
        unit: "kg",
      });
      expect(await read(`/products/${id}/movements`)).toEqual({
        movements: [
          {
            id: expect.any(Number),
            productId: id,
            type: "receipt",
            quantity: 1.5,
            comment: null,
            user: { id: expect.any(Number), username: "ivan" },
            createdAt: "1970-01-01T00:00:00.000Z",
          },
        ],
        nextBefore: null,
      });
      expect(await read("/stock-balances")).toEqual({
        stockBalances: [
          {
            productId: id,
            sku: "A-1",
            name: "Flour",
            unit: "kg",
            stockBalance: 1.5,
          },
        ],
      });
    });

    it("rejects a Receipt of 1.5 when the unit changes from kg to pcs while the request waits", async () => {
      const id = await createProduct();
      db.$client.exec("BEGIN IMMEDIATE");
      db.$client
        .prepare("UPDATE products SET unit = 'pcs' WHERE id = ?")
        .run(id);

      const receipt = track(
        authorized(request(server.url).post(`/products/${id}/receipts`)).send({
          quantity: 1.5,
        }),
      );
      const response = await commitWhileWaiting(receipt);

      expect(response.status).toBe(400);
      expect(response.body).toEqual({ error: "invalid_request" });
      expect(await probeHealth(server)).toBe(200);
      expect(await read(`/products/${id}`)).toEqual({
        id,
        sku: "A-1",
        name: "Flour",
        unit: "pcs",
      });
      expect(await read(`/products/${id}/movements`)).toEqual({
        movements: [],
        nextBefore: null,
      });
      expect(await read("/stock-balances")).toEqual({
        stockBalances: [
          {
            productId: id,
            sku: "A-1",
            name: "Flour",
            unit: "pcs",
            stockBalance: 0,
          },
        ],
      });
    });
  },
);
