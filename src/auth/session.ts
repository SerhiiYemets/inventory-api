import { createHash, randomBytes } from "node:crypto";
import type { Database } from "../db/client.js";
import { sessions } from "../db/schema.js";

export const SESSION_COOKIE_NAME = "__Host-session";
export const SESSION_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;

const TOKEN_BYTES = 32;

export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function createSession(db: Database, userId: number) {
  const token = randomBytes(TOKEN_BYTES).toString("base64url");
  const createdAt = Date.now();
  const expiresAt = createdAt + SESSION_LIFETIME_MS;
  db.insert(sessions)
    .values({
      tokenHash: hashSessionToken(token),
      userId,
      createdAt,
      expiresAt,
    })
    .run();
  return { token, expiresAt };
}
