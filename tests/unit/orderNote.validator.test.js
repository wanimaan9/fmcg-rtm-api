const { validateParseNoteRequest, MAX_NOTE_LENGTH } = require("../../src/validators/orderNote.validator");
const { ValidationError } = require("../../src/utils/errors");

function getValidationError(body) {
  try {
    validateParseNoteRequest(body);
  } catch (error) {
    return error;
  }
  throw new Error("Expected a ValidationError but none was thrown");
}

describe("validateParseNoteRequest", () => {
  test("accepts a valid body and trims the note", () => {
    expect(validateParseNoteRequest({ sales_rep_id: " rep-1 ", note: "  20 biscuit packs  " })).toEqual({
      salesRepId: "rep-1",
      note: "20 biscuit packs",
    });
  });

  test("rejects a missing body", () => {
    const error = getValidationError(undefined);
    expect(error).toBeInstanceOf(ValidationError);
    expect(error.message).toBe("Request body must be a JSON object");
  });

  test("lists every missing field", () => {
    expect(getValidationError({}).details).toEqual(["sales_rep_id is required", "note is required"]);
  });

  test.each([
    ["empty", ""],
    ["only spaces", "   "],
    ["a number", 42],
    ["an array", ["10 tea"]],
  ])("rejects a note that is %s", (_label, note) => {
    expect(getValidationError({ sales_rep_id: "rep-1", note }).details).toEqual(["note must be a non-empty string"]);
  });

  test(`rejects a note longer than ${MAX_NOTE_LENGTH} characters`, () => {
    const note = "x".repeat(MAX_NOTE_LENGTH + 1);
    expect(getValidationError({ sales_rep_id: "rep-1", note }).details).toEqual([
      `note must be at most ${MAX_NOTE_LENGTH} characters`,
    ]);
  });

  test(`accepts a note of exactly ${MAX_NOTE_LENGTH} characters`, () => {
    const note = "x".repeat(MAX_NOTE_LENGTH);
    expect(validateParseNoteRequest({ sales_rep_id: "rep-1", note }).note).toHaveLength(MAX_NOTE_LENGTH);
  });
});
