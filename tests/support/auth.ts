import request from "supertest";
import type { createApp } from "../../src/app.js";
import type { Database } from "../../src/db/client.js";
import { createUser } from "../../src/users/create-user.js";
import { TEST_SCRYPT_PARAMS } from "./db.js";

const username = "ivan";
const password = "correct horse battery";

export async function createUserAndSignIn(
  db: Database,
  app: ReturnType<typeof createApp>,
): Promise<string> {
  const result = await createUser(db, TEST_SCRYPT_PARAMS, {
    username,
    password,
  });
  if (!result.ok) {
    throw new Error(`Test User was not created: ${result.error}`);
  }
  const response = await request(app)
    .post("/auth/login")
    .send({ username, password });
  const cookie = response.get("Set-Cookie")?.[0];
  if (response.status !== 200 || cookie === undefined) {
    throw new Error(`Sign-in failed with status ${response.status}`);
  }
  return cookie.split("; ")[0] ?? "";
}
