import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Database } from "../src/db/client.js";
import { users } from "../src/db/schema.js";
import { createUser } from "../src/users/create-user.js";
import { openTestDatabase, TEST_SCRYPT_PARAMS } from "./support/db.js";

const validPassword = "correct horse battery";

describe("createUser", () => {
  let db: Database;

  beforeEach(() => {
    db = openTestDatabase();
  });

  afterEach(() => {
    db.$client.close();
  });

  it("creates a User with a normalized username", async () => {
    const result = await createUser(db, TEST_SCRYPT_PARAMS, {
      username: "  Ivan.Petrov_1-a ",
      password: validPassword,
    });

    expect(result).toEqual({
      ok: true,
      user: { id: expect.any(Number), username: "ivan.petrov_1-a" },
    });
  });

  it("reports a taken username, compared after normalization", async () => {
    await createUser(db, TEST_SCRYPT_PARAMS, {
      username: "ivan",
      password: validPassword,
    });

    const result = await createUser(db, TEST_SCRYPT_PARAMS, {
      username: " IVAN ",
      password: "another long password",
    });

    expect(result).toEqual({ ok: false, error: "username_taken" });
  });

  it.each([
    ["too short", "ab"],
    ["too long", "a".repeat(33)],
    ["empty after trimming", "   "],
    ["an inner space", "ivan petrov"],
    ["a disallowed character", "ivan@shop"],
    ["a non-ASCII letter", "іван"],
  ])("rejects a username with %s", async (_case, username) => {
    const result = await createUser(db, TEST_SCRYPT_PARAMS, {
      username,
      password: validPassword,
    });

    expect(result).toEqual({ ok: false, error: "invalid_username" });
  });

  it.each([
    ["3 characters", "abc"],
    ["32 characters", "a".repeat(32)],
  ])("accepts a username with %s", async (_case, username) => {
    const result = await createUser(db, TEST_SCRYPT_PARAMS, {
      username,
      password: validPassword,
    });

    expect(result.ok).toBe(true);
  });

  it.each([
    ["11 characters", "a".repeat(11)],
    ["129 characters", "a".repeat(129)],
  ])("rejects a password with %s", async (_case, password) => {
    const result = await createUser(db, TEST_SCRYPT_PARAMS, {
      username: "ivan",
      password,
    });

    expect(result).toEqual({ ok: false, error: "invalid_password" });
  });

  it.each([
    ["12 characters", "a".repeat(12)],
    ["128 characters", "a".repeat(128)],
    ["only digits", "123456789012"],
  ])("accepts a password with %s", async (_case, password) => {
    const result = await createUser(db, TEST_SCRYPT_PARAMS, {
      username: "ivan",
      password,
    });

    expect(result.ok).toBe(true);
  });

  it("does not store the password in plain text", async () => {
    await createUser(db, TEST_SCRYPT_PARAMS, {
      username: "ivan",
      password: validPassword,
    });

    const [row] = db.select().from(users).all();

    expect(row?.passwordHash).not.toContain(validPassword);
    expect(row?.passwordHash).toMatch(
      /^scrypt\$1024\$8\$1\$[A-Za-z0-9+/]{22}==\$[A-Za-z0-9+/]{86}==$/,
    );
  });
});
