import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import {
  copyFileSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import type { Database } from "../../src/db/client.js";
import { openTestDatabase } from "./db.js";

const RUN_LIMIT_MS = 30_000;
const STOP_LIMIT_MS = 5_000;
const CLI_PATH = "src/users/create-user-cli.ts";
const FAKE_TTY_URL = pathToFileURL(resolve("tests/support/fake-tty.ts")).href;

type TerminalMode = "raw" | "normal";

export interface CliResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  prompts: { text: string; mode: TerminalMode }[];
  finalMode: TerminalMode;
}

interface RunningCli {
  child: ChildProcess;
  closed: Promise<unknown>;
}

function parseTerminal(transcript: string) {
  const prompts: CliResult["prompts"] = [];
  let mode: TerminalMode = "normal";
  for (const part of transcript.split(/(<raw>|<normal>)/)) {
    if (part === "<raw>" || part === "<normal>") {
      mode = part === "<raw>" ? "raw" : "normal";
      continue;
    }
    for (const [text] of part.matchAll(/(?:Repeat p|P)assword: /g)) {
      prompts.push({ text, mode });
    }
  }
  return {
    prompts,
    finalMode: mode,
    stderr: transcript.replaceAll(/<raw>|<normal>/g, ""),
  };
}

async function closesWithin({ closed }: RunningCli, limitMs: number) {
  const timer = new AbortController();
  try {
    return await Promise.race([
      closed.then(() => true),
      sleep(limitMs, false, { signal: timer.signal }).catch(() => false),
    ]);
  } finally {
    timer.abort();
  }
}

async function stop(cli: RunningCli) {
  const { child } = cli;
  if (child.pid === undefined) {
    return;
  }
  try {
    process.kill(-child.pid, "SIGKILL");
  } catch {
    child.kill("SIGKILL");
  }
  if (!(await closesWithin(cli, STOP_LIMIT_MS))) {
    child.stdin?.destroy();
    child.stdout?.destroy();
    child.stderr?.destroy();
    throw new Error(`Process ${child.pid} did not stop`);
  }
}

export function createCliEnvironment() {
  const directory = mkdtempSync(join(tmpdir(), "inventory-api-cli-test-"));
  const databasePath = join(directory, "inventory.db");
  const running = new Set<RunningCli>();
  let db: Database | undefined;

  async function run(
    command: string,
    args: string[],
    options: { cwd?: string; env: NodeJS.ProcessEnv },
    answers: string[],
  ): Promise<CliResult> {
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: {
        PATH: process.env.PATH,
        TMPDIR: process.env.TMPDIR,
        HOME: directory,
        ...options.env,
      },
      detached: true,
      stdio: ["pipe", "pipe", "pipe"],
    });
    const cli = { child, closed: once(child, "close") };
    running.add(cli);

    const pending = [...answers];
    let stdout = "";
    let transcript = "";
    const answer = () => {
      const { prompts } = parseTerminal(transcript);
      while (
        pending.length > 0 &&
        prompts.length > answers.length - pending.length
      ) {
        child.stdin.write(pending.shift() ?? "");
      }
      if (pending.length === 0) {
        child.stdin.end();
      }
    };
    child.stdin.on("error", () => {});
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
      transcript += chunk;
      answer();
    });

    if (!(await closesWithin(cli, RUN_LIMIT_MS))) {
      const stopError = await stop(cli).catch((error: unknown) => error);
      throw new Error(`Command did not finish:\n${stdout}\n${transcript}`, {
        cause: stopError,
      });
    }
    running.delete(cli);
    return { exitCode: child.exitCode, stdout, ...parseTerminal(transcript) };
  }

  return {
    openDatabase() {
      db = openTestDatabase(databasePath);
      return db;
    },
    runCli(args: string[], answers: string[] = []) {
      return run(
        process.execPath,
        ["--import", "tsx", "--import", FAKE_TTY_URL, CLI_PATH, ...args],
        { env: { DATABASE_PATH: databasePath } },
        answers,
      );
    },
    runWithoutTerminal(args: string[]) {
      return run(
        process.execPath,
        ["--import", "tsx", CLI_PATH, ...args],
        { env: { DATABASE_PATH: databasePath } },
        [],
      );
    },
    runNpmScriptWithEnvFile(args: string[], answers: string[]) {
      copyFileSync("package.json", join(directory, "package.json"));
      for (const name of ["src", "node_modules"]) {
        symlinkSync(resolve(name), join(directory, name));
      }
      writeFileSync(join(directory, ".env"), "DATABASE_PATH=./inventory.db\n");
      return run(
        "npm",
        ["run", "user:create", "--", ...args],
        {
          cwd: directory,
          env: {
            NODE_OPTIONS: `--import=${FAKE_TTY_URL}`,
            npm_config_update_notifier: "false",
          },
        },
        answers,
      );
    },
    async dispose() {
      try {
        await Promise.all([...running].map(stop));
      } finally {
        try {
          db?.$client.close();
        } finally {
          rmSync(directory, { recursive: true, force: true });
        }
      }
    },
  };
}
