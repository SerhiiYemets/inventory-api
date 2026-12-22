import { sql } from "drizzle-orm";
import express from "express";
import type { Database } from "./db/client.js";

export interface AppDependencies {
  db: Database;
}

export function createApp({ db }: AppDependencies) {
  const app = express();

  app.get("/health", (_req, res) => {
    try {
      db.get(sql`SELECT 1`);
    } catch {
      res.status(503).json({ status: "error" });
      return;
    }
    res.status(200).json({ status: "ok" });
  });

  return app;
}
