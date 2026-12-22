import { DEFAULT_SCRYPT_PARAMS } from "../auth/password.js";
import { loadConfig } from "../config.js";
import { openDatabase, type Database } from "../db/client.js";
import { createUser } from "./create-user.js";

class InterruptedError extends Error {}

const ERROR_MESSAGES = {
  invalid_username:
    "Invalid username. Use 3-32 characters: a-z, 0-9, '.', '_' or '-'.",
  invalid_password: "Invalid password. Use 12-128 characters.",
  username_taken: "This username is already taken.",
} as const;

function hasUsersTable(db: Database): boolean {
  const row = db.$client
    .prepare(
      "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'users'",
    )
    .get();
  return row !== undefined;
}

function readHiddenLine(prompt: string): Promise<string> {
  const input = process.stdin;
  return new Promise((resolve, reject) => {
    let value = "";

    const finish = () => {
      input.off("data", onData);
      input.setRawMode(false);
      input.pause();
      process.stderr.write("\n");
    };

    const onData = (chunk: string) => {
      for (const char of chunk) {
        if (char === "\u0003") {
          finish();
          reject(new InterruptedError());
          return;
        }
        if (char === "\r" || char === "\n" || char === "\u0004") {
          finish();
          resolve(value);
          return;
        }
        if (char === "\u007f" || char === "\b") {
          value = [...value].slice(0, -1).join("");
          continue;
        }
        if (char >= " ") {
          value += char;
        }
      }
    };

    input.setEncoding("utf8");
    input.setRawMode(true);
    input.on("data", onData);
    input.resume();
    process.stderr.write(prompt);
  });
}

async function main(args: string[]): Promise<number> {
  const [username] = args;
  if (args.length !== 1 || username === undefined) {
    console.error("Usage: npm run user:create -- <username>");
    return 1;
  }
  if (!process.stdin.isTTY) {
    console.error(
      "Error: standard input is not an interactive terminal. Run this command in a terminal to enter the password.",
    );
    return 1;
  }

  const config = loadConfig();
  const db = openDatabase(config.databasePath);
  try {
    if (!hasUsersTable(db)) {
      console.error(
        `Error: the database tables do not exist in ${config.databasePath}. Run "npm run db:migrate" first.`,
      );
      return 1;
    }

    const password = await readHiddenLine("Password: ");
    const confirmation = await readHiddenLine("Repeat password: ");
    if (password !== confirmation) {
      console.error("Error: the passwords do not match.");
      return 1;
    }

    const result = await createUser(db, DEFAULT_SCRYPT_PARAMS, {
      username,
      password,
    });
    if (!result.ok) {
      console.error(`Error: ${ERROR_MESSAGES[result.error]}`);
      return 1;
    }

    console.log(
      `Created User: id=${result.user.id} username=${result.user.username}`,
    );
    return 0;
  } catch (error) {
    if (error instanceof InterruptedError) {
      console.error("Cancelled.");
      return 130;
    }
    throw error;
  } finally {
    process.stdin.setRawMode(false);
    db.$client.close();
  }
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    console.error(
      `Error: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exitCode = 1;
  },
);
