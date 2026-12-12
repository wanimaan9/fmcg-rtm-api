const { validateCheckInRequest } = require("../../src/validators/visit.validator");
const { ValidationError } = require("../../src/utils/errors");

const VALID_BODY = { sales_rep_id: "rep-1", outlet_id: "outlet-1", lat: 28.6517, lng: 77.1903 };

function getValidationError(body) {
  try {
    validateCheckInRequest(body);
  } catch (error) {
    return error;
  }
  throw new Error("Expected a ValidationError but none was thrown");
}

describe("validateCheckInRequest", () => {
  test("converts a valid snake_case body into camelCase input", () => {
    expect(validateCheckInRequest(VALID_BODY)).toEqual({
      salesRepId: "rep-1",
      outletId: "outlet-1",
      location: { lat: 28.6517, lng: 77.1903 },
    });
  });

  test.each([
    ["no body", undefined],
    ["null", null],
    ["an array", [VALID_BODY]],
    ["a string", "hello"],
  ])("rejects %s as the body", (_label, body) => {
    const error = getValidationError(body);
    expect(error).toBeInstanceOf(ValidationError);
    expect(error.message).toBe("Request body must be a JSON object");
  });

  test("lists every missing field at once", () => {
    expect(getValidationError({}).details).toEqual([
      "sales_rep_id is required",
      "outlet_id is required",
      "lat is required",
      "lng is required",
    ]);
  });

  test("rejects non-string ids and blank ids", () => {
    const error = getValidationError({ ...VALID_BODY, sales_rep_id: 42, outlet_id: "   " });
    expect(error.details).toEqual([
      "sales_rep_id must be a non-empty string",
      "outlet_id must be a non-empty string",
    ]);
  });

  test("rejects invalid coordinates", () => {
    const error = getValidationError({ ...VALID_BODY, lat: "abc", lng: 181 });
    expect(error.details).toEqual(["lat must be a number", "lng must be between -180 and 180"]);
  });

  test("accepts 0,0 as real coordinates (0 is not 'missing')", () => {
    expect(validateCheckInRequest({ ...VALID_BODY, lat: 0, lng: 0 }).location).toEqual({ lat: 0, lng: 0 });
  });
});
