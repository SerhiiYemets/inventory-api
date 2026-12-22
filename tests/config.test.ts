import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";

describe("loadConfig", () => {
  it.each(["", "   "])(
    "rejects PORT=%j instead of treating it as 0",
    (port) => {
      expect(() => loadConfig({ PORT: port })).toThrow("Invalid PORT");
    },
  );
});
