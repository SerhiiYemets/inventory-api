import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import type { Database } from "../../src/db/client.js";
import { openTestDatabase } from "./db.js";

const READY_LIMIT_MS = 20_000;
const HEALTH_LIMIT_MS = 500;
const LOCK_WAIT_LIMIT_MS = 4_000;
const STOP_LIMIT_MS = 5_000;
const POLL_INTERVAL_MS = 25;

export interface TestServer {
  url: string;
  isRunning: () => boolean;
  output: () => string;
  stop: () => Promise<void>;
}

async function findFreePorts(count: number): Promise<number[]> {
  const probes = Array.from({ length: count }, () => createServer().listen(0));
  try {
    await Promise.all(probes.map((probe) => once(probe, "listening")));
    return probes.map((probe) => (probe.address() as AddressInfo).port);
  } finally {
    await Promise.all(
      probes.map((probe) => new Promise((resolve) => probe.close(resolve))),
    );
  }
}

function spawnServer(port: number, databasePath: string): TestServer {
  const child = spawn(process.execPath, ["--import", "tsx", "src/server.ts"], {
    env: {
      PATH: process.env.PATH,
      TMPDIR: process.env.TMPDIR,
      PORT: String(port),
      DATABASE_PATH: databasePath,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let running = true;
  let output = "";
  const exited = new Promise<void>((resolve) => {
    const finish = () => {
      running = false;
      resolve();
    };
    child.once("exit", (code, signal) => {
      output += `\nexit code: ${code}, signal: ${signal}`;
      finish();
    });
    child.on("error", (error) => {
      output += `\n${error.message}`;
      if (child.pid === undefined) {
        finish();
      }
    });
  });
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding("utf8").on("data", (chunk: string) => {
      output += chunk;
    });
  }

  async function exitsWithinLimit() {
    const timer = new AbortController();
    await Promise.race([
      exited,
      sleep(STOP_LIMIT_MS, undefined, { signal: timer.signal }).catch(() => {}),
    ]);
    timer.abort();
    return !running;
  }

  return {
    url: `http://127.0.0.1:${port}`,
    isRunning: () => running,
    output: () => output,
    async stop() {
      for (const signal of ["SIGTERM", "SIGKILL"] as const) {
        if (!running) {
          return;
        }
        child.kill(signal);
        if (await exitsWithinLimit()) {
          return;
        }
      }
      throw new Error(`Server process ${child.pid} did not stop:\n${output}`);
    },
  };
}

export async function probeHealth(
  server: TestServer,
): Promise<number | "timeout"> {
  try {
    const response = await fetch(`${server.url}/health`, {
      signal: AbortSignal.timeout(HEALTH_LIMIT_MS),
    });
    await response.arrayBuffer();
    return response.status;
  } catch (error) {
    if (error instanceof Error && error.name === "TimeoutError") {
      return "timeout";
    }
    throw new Error(`Health check failed:\n${server.output()}`, {
      cause: error,
    });
  }
}

async function waitUntilReady(server: TestServer) {
  const deadline = performance.now() + READY_LIMIT_MS;
  while (performance.now() < deadline) {
    if (!server.isRunning()) {
      throw new Error(`Server exited before it was ready:\n${server.output()}`);
    }
    const isListening = server.output().includes("Server listening on port");
    if (isListening && (await probeHealth(server)) === 200) {
      return;
    }
    await sleep(POLL_INTERVAL_MS);
  }
  throw new Error(`Server did not become ready:\n${server.output()}`);
}

export async function waitUntilBlocked(server: TestServer) {
  const deadline = performance.now() + LOCK_WAIT_LIMIT_MS;
  while (performance.now() < deadline) {
    const health = await probeHealth(server);
    if (health === "timeout") {
      if (!server.isRunning()) {
        throw new Error(`Server exited:\n${server.output()}`);
      }
      return;
    }
    if (health !== 200) {
      throw new Error(`Health check gave ${health}:\n${server.output()}`);
    }
    await sleep(POLL_INTERVAL_MS);
  }
  throw new Error("Server did not start to wait for the write lock");
}

async function stopAll(servers: TestServer[]) {
  const results = await Promise.allSettled(
    servers.map((server) => server.stop()),
  );
  const failure = results.find((result) => result.status === "rejected");
  if (failure) {
    throw failure.reason;
  }
}

export function createServerEnvironment() {
  const directory = mkdtempSync(join(tmpdir(), "inventory-api-test-"));
  const databasePath = join(directory, "inventory.db");
  const servers: TestServer[] = [];
  let db: Database | undefined;

  return {
    openDatabase() {
      db = openTestDatabase(databasePath);
      return db;
    },
    async startServers(count: number) {
      const ports = await findFreePorts(count);
      const started = ports.map((port) => {
        const server = spawnServer(port, databasePath);
        servers.push(server);
        return server;
      });
      await Promise.all(started.map(waitUntilReady));
      return started;
    },
    async dispose() {
      try {
        db?.$client.close();
      } finally {
        try {
          await stopAll(servers);
        } finally {
          rmSync(directory, { recursive: true, force: true });
        }
      }
    },
  };
}
