import { eq, sql } from "drizzle-orm";
import express, {
  type CookieOptions,
  type ErrorRequestHandler,
  type Response,
} from "express";
import {
  DEFAULT_SCRYPT_PARAMS,
  hashPassword,
  verifyPassword,
  type ScryptParams,
} from "./auth/password.js";
import {
  createSession,
  deleteSession,
  findSessionUser,
  readSessionToken,
  SESSION_COOKIE_NAME,
  SESSION_LIFETIME_MS,
} from "./auth/session.js";
import type { Database } from "./db/client.js";
import { users } from "./db/schema.js";
import {
  listMovements,
  listStockBalances,
  recordReceipt,
  recordWriteOff,
  type RecordMovementResult,
} from "./movements/movements.js";
import {
  changeProduct,
  createProduct,
  getProduct,
} from "./products/products.js";
import { normalizeUsername } from "./users/create-user.js";

const SESSION_COOKIE_OPTIONS: CookieOptions = {
  httpOnly: true,
  secure: true,
  sameSite: "strict",
  path: "/",
};

const PRODUCT_ERROR_STATUS = {
  invalid_request: 400,
  product_not_found: 404,
  unit_locked: 409,
  sku_taken: 409,
} as const;

const MOVEMENT_ERROR_STATUS = {
  invalid_request: 400,
  product_not_found: 404,
  insufficient_stock: 409,
  stock_balance_limit_exceeded: 409,
} as const;

function sendMovementResult(res: Response, result: RecordMovementResult) {
  if (!result.ok) {
    res
      .status(MOVEMENT_ERROR_STATUS[result.error])
      .json(
        result.error === "insufficient_stock"
          ? { error: result.error, stockBalance: result.stockBalance }
          : { error: result.error },
      );
    return;
  }
  res.status(201).json(result.movement);
}

export interface AppDependencies {
  db: Database;
  scryptParams?: ScryptParams;
}

export function createApp({
  db,
  scryptParams = DEFAULT_SCRYPT_PARAMS,
}: AppDependencies) {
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

  app.post("/auth/login", express.json(), async (req, res) => {
    const body: unknown = req.body;
    if (
      typeof body !== "object" ||
      body === null ||
      !("username" in body) ||
      !("password" in body) ||
      typeof body.username !== "string" ||
      typeof body.password !== "string"
    ) {
      res.status(400).json({ error: "invalid_request" });
      return;
    }

    const user = db
      .select()
      .from(users)
      .where(eq(users.username, normalizeUsername(body.username)))
      .get();

    if (!user) {
      await hashPassword(body.password, scryptParams);
      res.status(401).json({ error: "invalid_credentials" });
      return;
    }
    if (!(await verifyPassword(body.password, user.passwordHash))) {
      res.status(401).json({ error: "invalid_credentials" });
      return;
    }

    const session = createSession(
      db,
      user.id,
      readSessionToken(req.headers.cookie),
    );
    res.cookie(SESSION_COOKIE_NAME, session.token, {
      ...SESSION_COOKIE_OPTIONS,
      maxAge: SESSION_LIFETIME_MS,
    });
    res.status(200).json({ id: user.id, username: user.username });
  });

  app.use((req, res, next) => {
    const token = readSessionToken(req.headers.cookie);
    const user = token === undefined ? null : findSessionUser(db, token);
    if (!user) {
      res.status(401).json({ error: "unauthorized" });
      return;
    }
    res.locals.user = user;
    next();
  });

  app.get("/auth/me", (_req, res) => {
    const { id, username } = res.locals.user;
    res.status(200).json({ id, username });
  });

  app.post("/auth/logout", (req, res) => {
    const token = readSessionToken(req.headers.cookie);
    if (token !== undefined) {
      deleteSession(db, token);
    }
    res.cookie(SESSION_COOKIE_NAME, "", {
      ...SESSION_COOKIE_OPTIONS,
      maxAge: 0,
    });
    res.status(204).end();
  });

  app.post("/products", express.json(), (req, res) => {
    const result = createProduct(db, req.body);
    if (!result.ok) {
      res
        .status(PRODUCT_ERROR_STATUS[result.error])
        .json({ error: result.error });
      return;
    }
    res.status(201).json(result.product);
  });

  app.get("/products/:id", (req, res) => {
    const result = getProduct(db, req.params.id);
    if (!result.ok) {
      res
        .status(PRODUCT_ERROR_STATUS[result.error])
        .json({ error: result.error });
      return;
    }
    res.status(200).json(result.product);
  });

  app.patch("/products/:id", express.json(), (req, res) => {
    const result = changeProduct(db, req.params.id, req.body);
    if (!result.ok) {
      res
        .status(PRODUCT_ERROR_STATUS[result.error])
        .json({ error: result.error });
      return;
    }
    res.status(200).json(result.product);
  });

  app.post("/products/:id/receipts", express.json(), (req, res) => {
    sendMovementResult(
      res,
      recordReceipt(db, res.locals.user, req.params.id, req.body),
    );
  });

  app.post("/products/:id/write-offs", express.json(), (req, res) => {
    sendMovementResult(
      res,
      recordWriteOff(db, res.locals.user, req.params.id, req.body),
    );
  });

  app.get("/products/:id/movements", (req, res) => {
    const result = listMovements(db, req.params.id, req.query);
    if (!result.ok) {
      res
        .status(MOVEMENT_ERROR_STATUS[result.error])
        .json({ error: result.error });
      return;
    }
    res
      .status(200)
      .json({ movements: result.movements, nextBefore: result.nextBefore });
  });

  app.get("/stock-balances", (_req, res) => {
    res.status(200).json({ stockBalances: listStockBalances(db) });
  });

  const handleError: ErrorRequestHandler = (error, _req, res, next) => {
    if (res.headersSent) {
      next(error);
      return;
    }
    const status: unknown = error?.status;
    if (typeof status === "number" && status >= 400 && status < 500) {
      res.status(status).json({ error: "invalid_request" });
      return;
    }
    console.error(error);
    res.status(500).json({ error: "internal_error" });
  };
  app.use(handleError);

  return app;
}
