import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import type { Database } from "../src/db/client.js";
import { sessions } from "../src/db/schema.js";
import { createUser } from "../src/users/create-user.js";
import { openTestDatabase, TEST_SCRYPT_PARAMS } from "./support/db.js";

const password = "correct horse battery";

describe("authenticated requests", () => {
  let db: Database;
  let app: ReturnType<typeof createApp>;
  let userId: number;

  beforeEach(async () => {
    db = openTestDatabase();
    app = createApp({ db, scryptParams: TEST_SCRYPT_PARAMS });
    const result = await createUser(db, TEST_SCRYPT_PARAMS, {
      username: "ivan",
      password,
    });
    if (!result.ok) {
      throw new Error(`Test User was not created: ${result.error}`);
    }
    userId = result.user.id;
  });

  afterEach(() => {
    db.$client.close();
  });

  async function signIn(): Promise<string> {
    const response = await request(app)
      .post("/auth/login")
      .send({ username: "ivan", password });
    const cookie = response.get("Set-Cookie")?.[0];
    if (response.status !== 200 || cookie === undefined) {
      throw new Error(`Sign-in failed with status ${response.status}`);
    }
    return cookie.split("; ")[0] ?? "";
  }

  it("returns the current User for GET /auth/me with a valid session", async () => {
    const cookie = await signIn();

    const response = await request(app).get("/auth/me").set("Cookie", cookie);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ id: userId, username: "ivan" });
  });

  it("rejects GET /auth/me without a session cookie", async () => {
    const response = await request(app).get("/auth/me");

    expect(response.status).toBe(401);
    expect(response.body).toEqual({ error: "unauthorized" });
  });

  it.each([
    ["an empty session cookie", "__Host-session="],
    ["an unknown session token", `__Host-session=${"a".repeat(43)}`],
    ["a malformed session cookie", "__Host-session=%%%; other=1"],
    ["a cookie header without a value", "__Host-session"],
    ["only other cookies", "theme=dark"],
  ])("rejects GET /auth/me with %s", async (_case, cookie) => {
    const response = await request(app).get("/auth/me").set("Cookie", cookie);

    expect(response.status).toBe(401);
    expect(response.body).toEqual({ error: "unauthorized" });
  });

  it("rejects a request without a session to a path that has no route", async () => {
    const response = await request(app).post("/no/such/path");

    expect(response.status).toBe(401);
    expect(response.body).toEqual({ error: "unauthorized" });
  });

  describe("a route registered after the app factory", () => {
    beforeEach(() => {
      app.get("/test/protected", (_req, res) => {
        res.status(200).json({ reached: true });
      });
    });

    it("rejects a request without a session", async () => {
      const response = await request(app).get("/test/protected");

      expect(response.status).toBe(401);
      expect(response.body).toEqual({ error: "unauthorized" });
    });

    it("lets a request with a valid session reach the route", async () => {
      const cookie = await signIn();

      const response = await request(app)
        .get("/test/protected")
        .set("Cookie", cookie);

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ reached: true });
    });
  });

  describe("session expiry", () => {
    const signedInAt = new Date("2026-01-01T00:00:00.000Z").getTime();
    const sevenDays = 7 * 24 * 60 * 60 * 1000;

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(signedInAt);
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("accepts the session just before 7 days even after use, and rejects it at 7 days", async () => {
      const cookie = await signIn();

      for (const elapsed of [1, 3 * 24 * 60 * 60 * 1000, sevenDays - 1]) {
        vi.setSystemTime(signedInAt + elapsed);
        const response = await request(app)
          .get("/auth/me")
          .set("Cookie", cookie);
        expect(response.status).toBe(200);
      }

      vi.setSystemTime(signedInAt + sevenDays);
      const response = await request(app).get("/auth/me").set("Cookie", cookie);

      expect(response.status).toBe(401);
      expect(response.body).toEqual({ error: "unauthorized" });
    });

    it("deletes an expired session when a request finds it", async () => {
      const cookie = await signIn();
      expect(db.select().from(sessions).all()).toHaveLength(1);

      vi.setSystemTime(signedInAt + sevenDays);
      const response = await request(app).get("/auth/me").set("Cookie", cookie);

      expect(response.status).toBe(401);
      expect(response.body).toEqual({ error: "unauthorized" });
      expect(db.select().from(sessions).all()).toEqual([]);
    });
  });

  it("keeps GET /health public", async () => {
    const response = await request(app).get("/health");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: "ok" });
  });
});
