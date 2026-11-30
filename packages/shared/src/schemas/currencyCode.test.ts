import { describe, expect, it } from "vitest";
import { currencyCode } from "./primitives";
import { exchangeRateSchema } from "./costing";

describe("currency codes (ECO-01.004)", () => {
  it("stores a three-letter code upper-case", () => {
    expect(currencyCode.parse(" kes ")).toBe("KES");
  });

  it("refuses free text that would never match an exchange rate", () => {
    expect(currencyCode.safeParse("KShs").success).toBe(false);
    expect(currencyCode.safeParse("Shillings").success).toBe(false);
    expect(
      exchangeRateSchema.safeParse({ schemaVersion: "1.0", code: "fx-1", baseCurrency: "usd", quoteCurrency: "K.E.S", rate: "130", effectiveFrom: "2026-01-01" }).success,
    ).toBe(false);
  });
});
