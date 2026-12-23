import { eq } from "drizzle-orm";
import type { Database } from "../db/client.js";
import { isUniqueViolation } from "../db/errors.js";
import { products } from "../db/schema.js";

export type Product = typeof products.$inferSelect;

export type CreateProductResult =
  | { ok: true; product: Product }
  | { ok: false; error: "invalid_request" | "sku_taken" };

export type GetProductResult =
  | { ok: true; product: Product }
  | { ok: false; error: "invalid_request" | "product_not_found" };

const ID_PATTERN = /^[1-9][0-9]*$/;
const SKU_PATTERN = /^[A-Za-z0-9._/-]{1,64}$/;
const NAME_MAX_LENGTH = 200;

export function parseId(text: string): number | undefined {
  const id = Number(text);
  return ID_PATTERN.test(text) && Number.isSafeInteger(id) ? id : undefined;
}

function parseSku(value: unknown): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  return SKU_PATTERN.test(trimmed) ? trimmed.toUpperCase() : undefined;
}

function parseName(value: unknown): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  const length = [...trimmed].length;
  return length >= 1 && length <= NAME_MAX_LENGTH ? trimmed : undefined;
}

function parseUnit(value: unknown): Product["unit"] | undefined {
  return products.unit.enumValues.find((unit) => unit === value);
}

export function createProduct(
  db: Database,
  input: unknown,
): CreateProductResult {
  if (typeof input !== "object" || input === null) {
    return { ok: false, error: "invalid_request" };
  }
  const sku = parseSku("sku" in input ? input.sku : undefined);
  const name = parseName("name" in input ? input.name : undefined);
  const unit = parseUnit("unit" in input ? input.unit : undefined);
  if (sku === undefined || name === undefined || unit === undefined) {
    return { ok: false, error: "invalid_request" };
  }

  try {
    const product = db
      .insert(products)
      .values({ sku, name, unit })
      .returning()
      .get();
    return { ok: true, product };
  } catch (error) {
    if (isUniqueViolation(error)) {
      return { ok: false, error: "sku_taken" };
    }
    throw error;
  }
}

export function getProduct(db: Database, idText: string): GetProductResult {
  const id = parseId(idText);
  if (id === undefined) {
    return { ok: false, error: "invalid_request" };
  }
  const product = db.select().from(products).where(eq(products.id, id)).get();
  return product
    ? { ok: true, product }
    : { ok: false, error: "product_not_found" };
}
