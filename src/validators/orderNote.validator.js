// Validates the POST /api/v1/orders/parse-note body. Throws ValidationError (400).
const { ValidationError } = require("../utils/errors");
const { checkRequiredString, isPlainObject } = require("./common");

// An order note is a few lines. The cap also bounds the cost and size of
// every request we send to the paid AI service.
const MAX_NOTE_LENGTH = 1000;

function validateParseNoteRequest(body) {
  if (!isPlainObject(body)) {
    throw new ValidationError("Request body must be a JSON object", ["Send sales_rep_id and note as JSON"]);
  }

  const errors = [];

  const repIdError = checkRequiredString(body.sales_rep_id, "sales_rep_id");
  if (repIdError) errors.push(repIdError);

  const noteError = checkRequiredString(body.note, "note");
  if (noteError) {
    errors.push(noteError);
  } else if (body.note.trim().length > MAX_NOTE_LENGTH) {
    errors.push(`note must be at most ${MAX_NOTE_LENGTH} characters`);
  }

  if (errors.length > 0) {
    throw new ValidationError("Invalid parse-note request", errors);
  }

  return { salesRepId: body.sales_rep_id.trim(), note: body.note.trim() };
}

module.exports = { validateParseNoteRequest, MAX_NOTE_LENGTH };
