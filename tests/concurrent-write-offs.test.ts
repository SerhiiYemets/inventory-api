import request, { type Response } from "supertest";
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

describe("Write-offs in separate server processes", { timeout: 60_000 }, () => {
  let environment: ReturnType<typeof createServerEnvironment>;
  let db: Database;
  let cookie: string;

  beforeEach(async () => {
    environment = createServerEnvironment();
    db = environment.openDatabase();
    const app = createApp({ db, scryptParams: TEST_SCRYPT_PARAMS });
    cookie = await createUserAndSignIn(db, app);
  }, HOOK_LIMIT_MS);

  afterEach(() => environment.dispose(), HOOK_LIMIT_MS);

  async function startServers(count: number) {
    const servers = await environment.startServers(count);
    const [first] = servers;
    if (first === undefined) {
      throw new Error("No server was started");
    }
    return { first, servers };
  }

  async function createProduct(
    server: TestServer,
    unit: string,
    quantity: number,
  ): Promise<number> {
    const product = await request(server.url)
      .post("/products")
      .set("Cookie", cookie)
      .timeout(REQUEST_LIMIT_MS)
      .send({ sku: "A-1", name: "Flour", unit });
    expect(product.status).toBe(201);
    const receipt = await request(server.url)
      .post(`/products/${product.body.id}/receipts`)
      .set("Cookie", cookie)
      .timeout(REQUEST_LIMIT_MS)
      .send({ quantity });
    expect(receipt.status).toBe(201);
    return product.body.id;
  }

  function sendWriteOff(
    server: TestServer,
    productId: number,
    quantity: number,
  ) {
    let isAnswered = false;
    const markAnswered = () => {
      isAnswered = true;
    };
    const response: Promise<Response> = request(server.url)
      .post(`/products/${productId}/write-offs`)
      .set("Cookie", cookie)
      .timeout(REQUEST_LIMIT_MS)
      .send({ quantity })
      .then((result) => result);
    response.then(markAnswered, markAnswered);
    return { response, isAnswered: () => isAnswered };
  }

  async function getStockBalance(server: TestServer): Promise<number> {
    const response = await request(server.url)
      .get("/stock-balances")
      .set("Cookie", cookie)
      .timeout(REQUEST_LIMIT_MS);
    expect(response.status).toBe(200);
    return response.body.stockBalances[0].stockBalance;
  }

  function countMovements() {
    return db.$client.prepare("SELECT COUNT(*) FROM movements").pluck().get();
  }

  async function expectRunning(server: TestServer) {
    expect(server.isRunning()).toBe(true);
    expect(await probeHealth(server)).toBe(200);
  }

  it("uses a conflicting Write-off that is committed while the request waits", async () => {
    const { first: server } = await startServers(1);
    const productId = await createProduct(server, "kg", 5);
    db.$client.exec("BEGIN IMMEDIATE");
    db.$client
      .prepare(
        `INSERT INTO movements (product_id, type, quantity, user_id, created_at)
         SELECT ?, 'write_off', 4000, id, 0 FROM users`,
      )
      .run(productId);

    const writeOff = sendWriteOff(server, productId, 2);
    await waitUntilBlocked(server);
    expect(server.isRunning()).toBe(true);
    expect(writeOff.isAnswered()).toBe(false);
    db.$client.exec("COMMIT");
    const response = await writeOff.response;

    expect(response.status).toBe(409);
    expect(response.body).toEqual({
      error: "insufficient_stock",
      stockBalance: 1,
    });
    await expectRunning(server);
    expect(await getStockBalance(server)).toBe(1);
  });

  it("accepts exactly as many parallel Write-offs of 1 as the Stock Balance allows", async () => {
    const { first, servers } = await startServers(2);
    const productId = await createProduct(first, "pcs", 20);
    db.$client.exec("BEGIN IMMEDIATE");

    const writeOffs = servers.flatMap((server) =>
      Array.from({ length: 20 }, () => sendWriteOff(server, productId, 1)),
    );
    await Promise.all(servers.map(waitUntilBlocked));
    expect(writeOffs.filter(({ isAnswered }) => isAnswered())).toHaveLength(0);
    db.$client.exec("ROLLBACK");
    const responses = await Promise.all(
      writeOffs.map(({ response }) => response),
    );

    expect(responses).toHaveLength(40);
    const accepted = responses.filter(({ status }) => status === 201);
    const rejected = responses.filter(({ status }) => status !== 201);
    expect(accepted).toHaveLength(20);
    expect(rejected).toHaveLength(20);
    for (const { status, body } of rejected) {
      expect(status).toBe(409);
      expect(body).toEqual({ error: "insufficient_stock", stockBalance: 0 });
    }
    await Promise.all(servers.map(expectRunning));
    expect(await getStockBalance(first)).toBe(0);
  });

  it("gives internal_error and records nothing after the write lock timeout", async () => {
    const { first: server } = await startServers(1);
    const productId = await createProduct(server, "kg", 5);
    const movementsBefore = countMovements();
    db.$client.exec("BEGIN IMMEDIATE");

    const startedAt = performance.now();
    const writeOff = sendWriteOff(server, productId, 2);
    await waitUntilBlocked(server);
    expect(writeOff.isAnswered()).toBe(false);
    const response = await writeOff.response;
    const waitedMs = performance.now() - startedAt;

    expect(response.status).toBe(500);
    expect(response.body).toEqual({ error: "internal_error" });
    expect(waitedMs).toBeGreaterThan(4_500);
    db.$client.exec("ROLLBACK");
    expect(countMovements()).toBe(movementsBefore);
    await expectRunning(server);
    expect(await getStockBalance(server)).toBe(5);
    const next = await sendWriteOff(server, productId, 2).response;
    expect(next.status).toBe(201);
    expect(await getStockBalance(server)).toBe(3);
  });
});
