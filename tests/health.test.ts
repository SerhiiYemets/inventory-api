import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { openDatabase, type Database } from "../src/db/client.js";

describe("GET /health", () => {
  let db: Database;

  beforeEach(() => {
    db = openDatabase(":memory:");
  });

  afterEach(() => {
    if (db.$client.open) {
      db.$client.close();
    }
  });

  it("responds 200 with ok status when the database is reachable", async () => {
    const response = await request(createApp({ db })).get("/health");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: "ok" });
  });

  it("responds 503 with error status when the database is unreachable", async () => {
    db.$client.close();

    const response = await request(createApp({ db })).get("/health");

    expect(response.status).toBe(503);
    expect(response.body).toEqual({ status: "error" });
  });
});
