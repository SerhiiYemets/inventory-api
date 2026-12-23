# 0003. Store quantities as integer thousandths

## Status

Accepted

## Context

Quantities have up to three decimal places, for example 1.5 kg or 2.355 m. SQLite `REAL` values and JavaScript numbers are binary floating-point values, so sums of decimal fractions are not exact: `0.1 + 0.2` is not equal to `0.3`. With such values, a Write-off of the full Stock Balance can fail, or a Stock Balance can stay slightly above zero.

The main candidates were:

- `REAL` values with rounding. Every sum and comparison must apply the same rounding.
- Decimal strings. They are exact, but SQLite cannot sum them, and JavaScript needs a decimal library.
- Integers in thousandths of the Unit of Measure. They are exact and need no new dependency.

## Decision

Store every quantity as an integer number of thousandths: 1.5 kg is stored as `1500`. Use the same scale for all Units of Measure, including pieces.

Use thousandths in all sums and comparisons. Convert only at the API boundary, where a quantity is a JSON number.

Do not check the number of decimal places with `Number.isInteger(quantity * 1000)`: in JavaScript, `1.001 * 1000` is `1000.9999999999999`. Check the decimal representation of the number first, and round the product only after that check passes.

Limit values so that integer calculations are exact and the conversion at the API boundary preserves a quantity to the thousandth:

- One Movement: at most 1,000,000 units, stored as `1_000_000_000`.
- The Stock Balance of one Product: at most 1,000,000,000 units, stored as `1_000_000_000_000`.

`Number.MAX_SAFE_INTEGER` thousandths is not a sufficient limit for the Stock Balance: near it, `9007199254740.991` and `9007199254740.990` are the same JavaScript number.

These limits do not limit the total of all Receipts or all Write-offs in the history. ADR 0004 covers these totals.

## Consequences

- Integer calculations within these limits are exact. In the API, a quantity is a JavaScript number, which cannot represent most decimal fractions exactly, but the conversion preserves the quantity to the thousandth.
- Raw values in the database are 1000 times larger than the quantities in the API. Every manual query must take this into account.
- More than three decimal places later need a data migration.
- A Receipt that would exceed the maximum Stock Balance is rejected.
