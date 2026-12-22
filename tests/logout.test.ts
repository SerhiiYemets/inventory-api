import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import type { Database } from "../src/db/client.js";
import { createUser } from "../src/users/create-user.js";
import { openTestDatabase, TEST_SCRYPT_PARAMS } from "./support/db.js";

const password = "correct horse battery";

describe("POST /auth/logout", () => {
  let db: Database;
  let app: ReturnType<typeof createApp>;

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

  it("signs out, clears the cookie, and invalidates the old token", async () => {
    const cookie = await signIn();

    const response = await request(app)
      .post("/auth/logout")
      .set("Cookie", cookie);

    expect(response.status).toBe(204);
    expect(response.text).toBe("");
    const cookies = response.get("Set-Cookie") ?? [];
    expect(cookies).toHaveLength(1);
    const [nameValue, ...attributes] = (cookies[0] ?? "").split("; ");
    expect(nameValue).toBe("__Host-session=");
    expect(attributes).toEqual(
      expect.arrayContaining([
        "Max-Age=0",
        "Path=/",
        "HttpOnly",
        "Secure",
        "SameSite=Strict",
      ]),
    );
    expect(attributes.some((attribute) => /^domain=/i.test(attribute))).toBe(
      false,
    );

    const me = await request(app).get("/auth/me").set("Cookie", cookie);
    expect(me.status).toBe(401);
    expect(me.body).toEqual({ error: "unauthorized" });
  });

  it("keeps another session of the same User valid", async () => {
    const signedOut = await signIn();
    const other = await signIn();
    expect(other).not.toBe(signedOut);

    const response = await request(app)
      .post("/auth/logout")
      .set("Cookie", signedOut);
    expect(response.status).toBe(204);

    const me = await request(app).get("/auth/me").set("Cookie", other);
    expect(me.status).toBe(200);
    expect(me.body).toMatchObject({ username: "ivan" });

    const old = await request(app).get("/auth/me").set("Cookie", signedOut);
    expect(old.status).toBe(401);
  });

  it.each([
    ["no session cookie", undefined],
    ["an unknown session token", `__Host-session=${"a".repeat(43)}`],
  ])("rejects sign-out with %s", async (_case, cookie) => {
    const pending = request(app).post("/auth/logout");
    const response = await (cookie === undefined
      ? pending
      : pending.set("Cookie", cookie));

    expect(response.status).toBe(401);
    expect(response.body).toEqual({ error: "unauthorized" });
    expect(response.get("Set-Cookie")).toBeUndefined();
  });
});
