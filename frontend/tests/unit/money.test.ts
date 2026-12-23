import { describe, expect, it } from "vitest";
import { formatMoney, parseMoneyInput } from "@/lib/money";

describe("formatMoney", () => {
  it.each([
    ["0.00", "0"],
    ["950.00", "950"],
    ["4800.00", "4,800"],
    ["4800.50", "4,800.50"],
    ["4800.5", "4,800.50"],
    ["-1250.00", "-1,250"],
    ["-0.00", "0"],
    ["1234567", "1,234,567"],
  ])("shows %s as %s", (value, shown) => {
    expect(formatMoney(value)).toBe(shown);
  });

  it("keeps every digit of amounts a floating point number would round", () => {
    expect(formatMoney("99999999999999999999.99")).toBe("99,999,999,999,999,999,999.99");
  });

  it.each([
    ["16872.00", "GBP", "£16,872"],
    ["16872.00", "USD", "$16,872"],
    ["-20.00", "EUR", "-€20"],
    ["16872.00", "CHF", "CHF\u00a016,872"],
  ])("shows %s in %s as %s", (value, currency, shown) => {
    expect(formatMoney(value, currency)).toBe(shown);
  });

  it("groups rupees the Indian way", () => {
    expect(formatMoney("145000.00", "INR")).toBe("₹1,45,000");
    expect(formatMoney("12345678.00", "INR")).toBe("₹1,23,45,678");
  });

  it("leaves text that is not an amount alone instead of guessing", () => {
    expect(formatMoney("1e3")).toBe("1e3");
    expect(formatMoney("")).toBe("");
  });
});

describe("parseMoneyInput", () => {
  it.each([
    ["4,800", "4800.00"],
    ["1,45,000", "145000.00"],
    ["12,34,56,789", "123456789.00"],
    ["1,234,567.5", "1234567.50"],
    ["4800.5", "4800.50"],
    ["  0  ", "0.00"],
    ["007", "7.00"],
    ["4800.", "4800.00"],
    [".5", "0.50"],
    ["9999999999.99", "9999999999.99"],
  ])("reads %s as %s", (typed, amount) => {
    expect(parseMoneyInput(typed)).toBe(amount);
  });

  it.each([
    "",
    " ",
    ".",
    ",",
    "4.800",
    "4.800,00",
    "1,5",
    "12,34",
    "1,2345",
    "0,800",
    "48,00,0",
    "1,45,000,000",
    "4,800,",
    "4 800",
    "-5",
    "1e3",
    "4k",
    "£4,800",
    "4800.123",
  ])("does not guess what %j means", (typed) => {
    expect(parseMoneyInput(typed)).toBeNull();
  });

  it("reads back everything formatMoney writes", () => {
    for (const amount of ["0.00", "999.99", "4800.00", "145000.00", "9999999999.99"]) {
      expect(parseMoneyInput(formatMoney(amount))).toBe(amount);
    }
  });
});
