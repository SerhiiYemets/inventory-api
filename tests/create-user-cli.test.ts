import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { users } from "../src/db/schema.js";
import { createUser } from "../src/users/create-user.js";
import { createCliEnvironment } from "./support/create-user-cli.js";
import { TEST_SCRYPT_PARAMS } from "./support/db.js";

const password = "correct horse battery";
const enter = "\r";
const matchingAnswers = [password + enter, password + enter];

describe("user:create command", { timeout: 60_000 }, () => {
  let cli: ReturnType<typeof createCliEnvironment>;

  beforeEach(() => {
    cli = createCliEnvironment();
  });

  afterEach(() => cli.dispose(), 20_000);

  it("creates a User who can sign in with the entered password", async () => {
    const db = cli.openDatabase();

    const result = await cli.runCli(["ivan"], matchingAnswers);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toBe("Created User: id=1 username=ivan\n");
    const signIn = await request(
      createApp({ db, scryptParams: TEST_SCRYPT_PARAMS }),
    )
      .post("/auth/login")
      .send({ username: "ivan", password });
    expect(signIn.status).toBe(200);
    expect(signIn.body).toEqual({ id: 1, username: "ivan" });
  });

  it("stores the password hash with the ADR 0002 parameters", async () => {
    const db = cli.openDatabase();

    await cli.runCli(["ivan"], matchingAnswers);

    const [user] = db.select().from(users).all();
    expect(user?.passwordHash).toMatch(/^scrypt\$131072\$8\$1\$/);
  });

  it("asks for the password twice in raw mode and never prints it", async () => {
    cli.openDatabase();

    const result = await cli.runCli(["ivan"], matchingAnswers);

    expect(result.prompts).toEqual([
      { text: "Password: ", mode: "raw" },
      { text: "Repeat password: ", mode: "raw" },
    ]);
    expect(result.finalMode).toBe("normal");
    expect(result.stdout + result.stderr).not.toContain(password);
  });

  it("lets Backspace remove the last character of the password", async () => {
    cli.openDatabase();

    const result = await cli.runCli(
      ["ivan"],
      [`${password}x\u007f${enter}`, password + enter],
    );

    expect(result.exitCode).toBe(0);
  });

  it("rejects passwords that do not match", async () => {
    const db = cli.openDatabase();

    const result = await cli.runCli(
      ["ivan"],
      [password + enter, "another long password" + enter],
    );

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("Error: the passwords do not match.");
    expect(result.stdout + result.stderr).not.toContain(password);
    expect(result.stdout + result.stderr).not.toContain(
      "another long password",
    );
    expect(result.finalMode).toBe("normal");
    expect(db.select().from(users).all()).toEqual([]);
  });

  it("rejects a taken username and keeps the existing User", async () => {
    const db = cli.openDatabase();
    await createUser(db, TEST_SCRYPT_PARAMS, { username: "ivan", password });
    const before = db.select().from(users).all();

    const result = await cli.runCli(
      ["ivan"],
      ["another long password" + enter, "another long password" + enter],
    );

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("Error: This username is already taken.");
    expect(result.stdout + result.stderr).not.toContain(
      "another long password",
    );
    expect(result.finalMode).toBe("normal");
    expect(before).toHaveLength(1);
    expect(db.select().from(users).all()).toEqual(before);
  });

  it.each([
    ["username", "iv", password, "Error: Invalid username."],
    ["password", "ivan", "short", "Error: Invalid password."],
  ])(
    "rejects an invalid %s with a clear message",
    async (_case, username, enteredPassword, message) => {
      const db = cli.openDatabase();

      const result = await cli.runCli(
        [username],
        [enteredPassword + enter, enteredPassword + enter],
      );

      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain(message);
      expect(result.stdout + result.stderr).not.toContain(enteredPassword);
      expect(result.finalMode).toBe("normal");
      expect(db.select().from(users).all()).toEqual([]);
    },
  );

  it("gives a migration hint and asks for no password when the tables are missing", async () => {
    const result = await cli.runCli(["ivan"]);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('Run "npm run db:migrate" first.');
    expect(result.prompts).toEqual([]);
    expect(result.finalMode).toBe("normal");
  });

  it("refuses to run without an interactive terminal", async () => {
    const db = cli.openDatabase();

    const result = await cli.runWithoutTerminal(["ivan"]);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain(
      "Error: standard input is not an interactive terminal.",
    );
    expect(result.prompts).toEqual([]);
    expect(db.select().from(users).all()).toEqual([]);
  });

  it.each([
    ["first", ["correct\u0003"]],
    ["second", [password + enter, "correct\u0003"]],
  ])("stops on Ctrl+C at the %s password prompt", async (_case, answers) => {
    const db = cli.openDatabase();

    const result = await cli.runCli(["ivan"], answers);

    expect(result.exitCode).toBe(130);
    expect(result.stderr).toContain("Cancelled.");
    expect(result.stdout + result.stderr).not.toContain("correct");
    expect(result.prompts).toHaveLength(answers.length);
    expect(result.finalMode).toBe("normal");
    expect(db.select().from(users).all()).toEqual([]);
  });

  it.each([
    ["no username", []],
    ["a password as an extra argument", ["ivan", password]],
  ])("prints the usage for %s", async (_case, args) => {
    const db = cli.openDatabase();

    const result = await cli.runCli(args);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toBe("Usage: npm run user:create -- <username>\n");
    expect(result.stdout).toBe("");
    expect(db.select().from(users).all()).toEqual([]);
  });

  it("uses the database from .env when run through npm", async () => {
    const db = cli.openDatabase();

    const result = await cli.runNpmScriptWithEnvFile(["ivan"], matchingAnswers);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("Created User: id=1 username=ivan\n");
    expect(db.select().from(users).all()).toMatchObject([
      { id: 1, username: "ivan" },
    ]);
  });
});
