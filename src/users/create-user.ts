import { hashPassword, type ScryptParams } from "../auth/password.js";
import type { Database } from "../db/client.js";
import { users } from "../db/schema.js";

export interface NewUser {
  username: string;
  password: string;
}

export type CreateUserResult =
  | { ok: true; user: { id: number; username: string } }
  | {
      ok: false;
      error: "invalid_username" | "invalid_password" | "username_taken";
    };

const USERNAME_PATTERN = /^[a-z0-9._-]{3,32}$/;
const PASSWORD_MIN_LENGTH = 12;
const PASSWORD_MAX_LENGTH = 128;

export function normalizeUsername(username: string): string {
  return username.trim().toLowerCase();
}

function isUniqueViolation(error: unknown): boolean {
  let current: unknown = error;
  while (current instanceof Error) {
    if ((current as { code?: unknown }).code === "SQLITE_CONSTRAINT_UNIQUE") {
      return true;
    }
    current = current.cause;
  }
  return false;
}

export async function createUser(
  db: Database,
  scryptParams: ScryptParams,
  { username, password }: NewUser,
): Promise<CreateUserResult> {
  const normalized = normalizeUsername(username);
  if (!USERNAME_PATTERN.test(normalized)) {
    return { ok: false, error: "invalid_username" };
  }
  const passwordLength = [...password].length;
  if (
    passwordLength < PASSWORD_MIN_LENGTH ||
    passwordLength > PASSWORD_MAX_LENGTH
  ) {
    return { ok: false, error: "invalid_password" };
  }

  const passwordHash = await hashPassword(password, scryptParams);

  try {
    const user = db
      .insert(users)
      .values({ username: normalized, passwordHash, createdAt: Date.now() })
      .returning({ id: users.id, username: users.username })
      .get();
    return { ok: true, user };
  } catch (error) {
    if (isUniqueViolation(error)) {
      return { ok: false, error: "username_taken" };
    }
    throw error;
  }
}
