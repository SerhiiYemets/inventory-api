import { eq, sql } from "drizzle-orm";
import type { Database } from "../db/client.js";
import { movements, products } from "../db/schema.js";
import { parseId } from "../products/products.js";
import { fromThousandths, parseQuantity, suitsUnit } from "./quantity.js";

const stockBalanceThousandths = sql<number>`COALESCE(SUM(CASE ${movements.type} WHEN 'receipt' THEN ${movements.quantity} ELSE -${movements.quantity} END), 0)`;

export interface MovementAuthor {
  id: number;
  username: string;
}

export interface Movement {
  id: number;
  productId: number;
  type: (typeof movements.$inferSelect)["type"];
  quantity: number;
  comment: string | null;
  user: MovementAuthor;
  createdAt: string;
}

export type RecordMovementResult =
  | { ok: true; movement: Movement }
  | {
      ok: false;
      error:
        | "invalid_request"
        | "product_not_found"
        | "stock_balance_limit_exceeded";
    }
  | { ok: false; error: "insufficient_stock"; stockBalance: number };

const COMMENT_MAX_LENGTH = 500;
const MAX_STOCK_BALANCE_THOUSANDTHS = 1_000_000_000_000;

function parseComment(value: unknown): string | null | undefined {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  if ([...trimmed].length > COMMENT_MAX_LENGTH) {
    return undefined;
  }
  return trimmed === "" ? null : trimmed;
}

function recordMovement(
  db: Database,
  user: MovementAuthor,
  type: Movement["type"],
  productIdText: string,
  input: unknown,
): RecordMovementResult {
  const productId = parseId(productIdText);
  if (productId === undefined || typeof input !== "object" || input === null) {
    return { ok: false, error: "invalid_request" };
  }
  const quantityThousandths = parseQuantity(
    "quantity" in input ? input.quantity : undefined,
  );
  const comment = parseComment("comment" in input ? input.comment : undefined);
  if (quantityThousandths === undefined || comment === undefined) {
    return { ok: false, error: "invalid_request" };
  }

  return db.transaction(
    (tx): RecordMovementResult => {
      const product = tx
        .select()
        .from(products)
        .where(eq(products.id, productId))
        .get();
      if (!product) {
        return { ok: false, error: "product_not_found" };
      }
      if (!suitsUnit(quantityThousandths, product.unit)) {
        return { ok: false, error: "invalid_request" };
      }

      const balance = tx
        .select({ thousandths: stockBalanceThousandths })
        .from(movements)
        .where(eq(movements.productId, productId))
        .get();
      if (!balance) {
        throw new Error("The Stock Balance query returned no row");
      }
      if (type === "write_off" && quantityThousandths > balance.thousandths) {
        return {
          ok: false,
          error: "insufficient_stock",
          stockBalance: fromThousandths(balance.thousandths),
        };
      }
      if (
        type === "receipt" &&
        balance.thousandths + quantityThousandths >
          MAX_STOCK_BALANCE_THOUSANDTHS
      ) {
        return { ok: false, error: "stock_balance_limit_exceeded" };
      }

      const row = tx
        .insert(movements)
        .values({
          productId,
          type,
          quantity: quantityThousandths,
          comment,
          userId: user.id,
          createdAt: Date.now(),
        })
        .returning()
        .get();
      return {
        ok: true,
        movement: {
          id: row.id,
          productId: row.productId,
          type: row.type,
          quantity: fromThousandths(row.quantity),
          comment: row.comment,
          user: { id: user.id, username: user.username },
          createdAt: new Date(row.createdAt).toISOString(),
        },
      };
    },
    { behavior: "immediate" },
  );
}

export function recordReceipt(
  db: Database,
  user: MovementAuthor,
  productIdText: string,
  input: unknown,
): RecordMovementResult {
  return recordMovement(db, user, "receipt", productIdText, input);
}

export function recordWriteOff(
  db: Database,
  user: MovementAuthor,
  productIdText: string,
  input: unknown,
): RecordMovementResult {
  return recordMovement(db, user, "write_off", productIdText, input);
}

export function listStockBalances(db: Database) {
  return db
    .select({
      productId: products.id,
      sku: products.sku,
      name: products.name,
      unit: products.unit,
      stockBalance: stockBalanceThousandths,
    })
    .from(products)
    .leftJoin(movements, eq(movements.productId, products.id))
    .groupBy(products.id)
    .orderBy(products.sku)
    .all()
    .map((row) => ({
      ...row,
      stockBalance: fromThousandths(row.stockBalance),
    }));
}
