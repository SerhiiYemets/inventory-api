import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import type { Database } from "../src/db/client.js";
import { createUser } from "../src/users/create-user.js";
import { openTestDatabase, TEST_SCRYPT_PARAMS } from "./support/db.js";

const password = "correct horse battery";

describe("POST /auth/login", () => {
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

  async function signIn(
    signInPassword: string = password,
    cookie?: string,
  ): Promise<request.Response> {
    const pending = request(app)
      .post("/auth/login")
      .send({ username: "ivan", password: signInPassword });
    return cookie === undefined ? pending : pending.set("Cookie", cookie);
  }

  function sessionCookie(response: request.Response): string {
    const cookie = response.get("Set-Cookie")?.[0];
    if (response.status !== 200 || cookie === undefined) {
      throw new Error(`Sign-in failed with status ${response.status}`);
    }
    return cookie.split("; ")[0] ?? "";
  }

  it("replaces the session from the request and keeps other sessions", async () => {
    const other = sessionCookie(await signIn());
    const previous = sessionCookie(await signIn());

    const response = await signIn(password, previous);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ id: userId, username: "ivan" });
    const current = sessionCookie(response);
    expect(current).not.toBe(previous);

    const old = await request(app).get("/auth/me").set("Cookie", previous);
    expect(old.status).toBe(401);
    expect(old.body).toEqual({ error: "unauthorized" });

    const me = await request(app).get("/auth/me").set("Cookie", current);
    expect(me.status).toBe(200);
    expect(me.body).toEqual({ id: userId, username: "ivan" });

    const independent = await request(app).get("/auth/me").set("Cookie", other);
    expect(independent.status).toBe(200);
    expect(independent.body).toEqual({ id: userId, username: "ivan" });
  });

  it("keeps the session from the request after a wrong password", async () => {
    const previous = sessionCookie(await signIn());

    const response = await signIn("wrong password here", previous);

    expect(response.status).toBe(401);
    expect(response.body).toEqual({ error: "invalid_credentials" });
    expect(response.get("Set-Cookie")).toBeUndefined();

    const me = await request(app).get("/auth/me").set("Cookie", previous);
    expect(me.status).toBe(200);
    expect(me.body).toEqual({ id: userId, username: "ivan" });
  });

  it("signs the User in and returns the User", async () => {
    const response = await request(app)
      .post("/auth/login")
      .send({ username: "ivan", password });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ id: userId, username: "ivan" });
  });

  it("sets the session cookie with every required attribute", async () => {
    const response = await request(app)
      .post("/auth/login")
      .send({ username: "ivan", password });

    const cookies = response.get("Set-Cookie") ?? [];
    expect(cookies).toHaveLength(1);
    const [nameValue, ...attributes] = (cookies[0] ?? "").split("; ");
    expect(nameValue).toMatch(/^__Host-session=[A-Za-z0-9_-]{43}$/);
    expect(attributes).toEqual(
      expect.arrayContaining([
        "Max-Age=604800",
        "Path=/",
        "HttpOnly",
        "Secure",
        "SameSite=Strict",
      ]),
    );
    expect(attributes.some((attribute) => /^domain=/i.test(attribute))).toBe(
      false,
    );
  });

  it("trims and lowercases the username before lookup", async () => {
    const response = await request(app)
      .post("/auth/login")
      .send({ username: "  IVAN ", password });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ id: userId, username: "ivan" });
  });

  it("rejects a wrong password without a session cookie", async () => {
    const response = await request(app)
      .post("/auth/login")
      .send({ username: "ivan", password: "wrong password here" });

    expect(response.status).toBe(401);
    expect(response.body).toEqual({ error: "invalid_credentials" });
    expect(response.get("Set-Cookie")).toBeUndefined();
  });

  it("rejects an unknown username with the same response as a wrong password", async () => {
    const response = await request(app)
      .post("/auth/login")
      .send({ username: "petro", password });

    expect(response.status).toBe(401);
    expect(response.body).toEqual({ error: "invalid_credentials" });
    expect(response.get("Set-Cookie")).toBeUndefined();
  });

  it("does not apply format rules at sign-in", async () => {
    const response = await request(app)
      .post("/auth/login")
      .send({ username: "a b", password: "x" });

    expect(response.status).toBe(401);
    expect(response.body).toEqual({ error: "invalid_credentials" });
  });

  it.each([
    ["invalid JSON", "application/json", '{"username": "ivan",'],
    ["JSON null", "application/json", "null"],
    ["a JSON array", "application/json", "[]"],
    ["a non-JSON content type", "text/plain", "username=ivan"],
    ["a missing username", "application/json", JSON.stringify({ password })],
    [
      "a missing password",
      "application/json",
      JSON.stringify({ username: "ivan" }),
    ],
    [
      "a non-string username",
      "application/json",
      JSON.stringify({ username: 42, password }),
    ],
    [
      "a non-string password",
      "application/json",
      JSON.stringify({ username: "ivan", password: null }),
    ],
  ])("rejects a body with %s", async (_case, contentType, body) => {
    const response = await request(app)
      .post("/auth/login")
      .set("Content-Type", contentType)
      .send(body);

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: "invalid_request" });
    expect(response.get("Set-Cookie")).toBeUndefined();
  });
});
