const { validateCreateOrderRequest } = require("../../src/validators/order.validator");

const VALID_BODY = {
  sales_rep_id: "rep-1",
  outlet_id: "outlet-1",
  items: [
    { sku_code: "SKU-BIS-001", qty: 24 },
    { sku_code: "SKU-TEA-003", qty: 10 },
  ],
};

function getValidationError(body) {
  try {
    validateCreateOrderRequest(body);
  } catch (error) {
    return error;
  }
  throw new Error("Expected a ValidationError but none was thrown");
}

describe("validateCreateOrderRequest", () => {
  test("converts a valid body into camelCase input", () => {
    expect(validateCreateOrderRequest(VALID_BODY)).toEqual({
      salesRepId: "rep-1",
      outletId: "outlet-1",
      items: [
        { skuCode: "SKU-BIS-001", qty: 24 },
        { skuCode: "SKU-TEA-003", qty: 10 },
      ],
    });
  });

  test("rejects a missing body", () => {
    expect(getValidationError(undefined).message).toBe("Request body must be a JSON object");
  });

  test("lists every missing top-level field", () => {
    expect(getValidationError({}).details).toEqual([
      "sales_rep_id is required",
      "outlet_id is required",
      "items is required",
    ]);
  });

  test.each([
    ["an empty array", []],
    ["an object", { sku_code: "SKU-BIS-001", qty: 1 }],
  ])("rejects items given as %s", (_label, items) => {
    expect(getValidationError({ ...VALID_BODY, items }).details).toEqual(["items must be a non-empty array"]);
  });

  test("rejects more than 50 items", () => {
    const items = Array.from({ length: 51 }, (_, i) => ({ sku_code: `SKU-${i}`, qty: 1 }));
    expect(getValidationError({ ...VALID_BODY, items }).details).toEqual([
      "items cannot contain more than 50 entries",
    ]);
  });

  test.each([
    ["zero", 0],
    ["negative", -5],
    ["a fraction", 2.5],
    ["a string", "10"],
    ["missing", undefined],
    ["too large", 100001],
  ])("rejects qty that is %s", (_label, qty) => {
    const error = getValidationError({ ...VALID_BODY, items: [{ sku_code: "SKU-BIS-001", qty }] });
    expect(error.details).toEqual(["items[0].qty must be a whole number between 1 and 100000"]);
  });

  test("points at the exact item that is wrong", () => {
    const error = getValidationError({
      ...VALID_BODY,
      items: [{ sku_code: "SKU-BIS-001", qty: 1 }, "not-an-object", { qty: 3 }],
    });
    expect(error.details).toEqual([
      "items[1] must be an object with sku_code and qty",
      "items[2].sku_code is required",
    ]);
  });

  test("rejects the same SKU twice", () => {
    const error = getValidationError({
      ...VALID_BODY,
      items: [
        { sku_code: "SKU-BIS-001", qty: 1 },
        { sku_code: "SKU-BIS-001", qty: 2 },
      ],
    });
    expect(error.details).toEqual(["items[1].sku_code SKU-BIS-001 appears more than once; combine it into one line"]);
  });
});
