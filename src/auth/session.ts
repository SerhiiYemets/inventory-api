import { createHash, randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Database } from "../db/client.js";
import { sessions, users } from "../db/schema.js";

export const SESSION_COOKIE_NAME = "__Host-session";
export const SESSION_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;

const TOKEN_BYTES = 32;

export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function readSessionToken(
  cookieHeader: string | undefined,
): string | undefined {
  if (cookieHeader === undefined) {
    return undefined;
  }
  for (const pair of cookieHeader.split(";")) {
    const separator = pair.indexOf("=");
    if (separator === -1) {
      continue;
    }
    if (pair.slice(0, separator).trim() === SESSION_COOKIE_NAME) {
      const value = pair.slice(separator + 1).trim();
      return value === "" ? undefined : value;
    }
  }
  return undefined;
}

export function createSession(
  db: Database,
  userId: number,
  previousToken?: string,
) {
  const token = randomBytes(TOKEN_BYTES).toString("base64url");
  const createdAt = Date.now();
  const expiresAt = createdAt + SESSION_LIFETIME_MS;
  db.transaction((tx) => {
    if (previousToken !== undefined) {
      tx.delete(sessions)
        .where(eq(sessions.tokenHash, hashSessionToken(previousToken)))
        .run();
    }
    tx.insert(sessions)
      .values({
        tokenHash: hashSessionToken(token),
        userId,
        createdAt,
        expiresAt,
      })
      .run();
  });
  return { token, expiresAt };
}

export function deleteSession(db: Database, token: string) {
  db.delete(sessions)
    .where(eq(sessions.tokenHash, hashSessionToken(token)))
    .run();
}

export function findSessionUser(db: Database, token: string) {
  const tokenHash = hashSessionToken(token);
  const row = db
    .select({
      id: users.id,
      username: users.username,
      expiresAt: sessions.expiresAt,
    })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(eq(sessions.tokenHash, tokenHash))
    .get();
  if (!row) {
    return null;
  }
  if (row.expiresAt <= Date.now()) {
    db.delete(sessions).where(eq(sessions.tokenHash, tokenHash)).run();
    return null;
  }
  return { id: row.id, username: row.username };
}
