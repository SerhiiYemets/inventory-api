import type { Product } from "../products/products.js";

const THOUSANDTHS_PER_UNIT = 1000;
const MAX_MOVEMENT_QUANTITY = 1_000_000;
const QUANTITY_PATTERN = /^[0-9]+(\.[0-9]{1,3})?$/;

export function parseQuantity(value: unknown): number | undefined {
  if (
    typeof value !== "number" ||
    value <= 0 ||
    value > MAX_MOVEMENT_QUANTITY ||
    !QUANTITY_PATTERN.test(String(value))
  ) {
    return undefined;
  }
  return Math.round(value * THOUSANDTHS_PER_UNIT);
}

export function suitsUnit(thousandths: number, unit: Product["unit"]): boolean {
  return unit !== "pcs" || thousandths % THOUSANDTHS_PER_UNIT === 0;
}

export function fromThousandths(thousandths: number): number {
  return thousandths / THOUSANDTHS_PER_UNIT;
}
