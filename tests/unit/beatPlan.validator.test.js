const { validateBeatPlanRequest } = require("../../src/validators/beatPlan.validator");
const { ValidationError } = require("../../src/utils/errors");

const params = { repId: "rep-1" };

// Runs the validator and returns the thrown error (or fails if nothing was thrown).
function getValidationError(query) {
  try {
    validateBeatPlanRequest(params, query);
  } catch (error) {
    return error;
  }
  throw new Error("Expected a ValidationError but none was thrown");
}

describe("validateBeatPlanRequest", () => {
  test("accepts a date without coordinates", () => {
    expect(validateBeatPlanRequest(params, { date: "2026-12-14" })).toEqual({
      repId: "rep-1",
      date: "2026-12-14",
      startLocation: null,
    });
  });

  test("converts lat/lng query strings into numbers", () => {
    const result = validateBeatPlanRequest(params, { date: "2026-12-14", lat: "28.65", lng: "77.19" });
    expect(result.startLocation).toEqual({ lat: 28.65, lng: 77.19 });
  });

  test("requires date", () => {
    const error = getValidationError({});
    expect(error).toBeInstanceOf(ValidationError);
    expect(error.statusCode).toBe(400);
    expect(error.details).toContain("date is required (format YYYY-MM-DD)");
  });

  test("rejects an impossible date", () => {
    expect(getValidationError({ date: "2026-02-30" }).details).toContain(
      "date must be a valid date in YYYY-MM-DD format"
    );
  });

  test("rejects lat without lng", () => {
    expect(getValidationError({ date: "2026-12-14", lat: "28.65" }).details).toContain(
      "lat and lng must be provided together"
    );
  });

  test("rejects blank coordinates instead of treating them as 0", () => {
    const error = getValidationError({ date: "2026-12-14", lat: "", lng: "" });
    expect(error.details).toEqual(["lat must be a number", "lng must be a number"]);
  });

  test("rejects out-of-range coordinates", () => {
    const error = getValidationError({ date: "2026-12-14", lat: "95", lng: "200" });
    expect(error.details).toEqual(["lat must be between -90 and 90", "lng must be between -180 and 180"]);
  });

  test("reports several problems at once", () => {
    const error = getValidationError({ date: "bad", lat: "abc", lng: "77" });
    expect(error.details).toHaveLength(2);
  });
});
