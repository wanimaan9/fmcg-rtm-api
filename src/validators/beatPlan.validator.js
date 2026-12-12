// Validates GET /api/v1/reps/:repId/beat-plan input and converts it into
// clean values for the service. Throws ValidationError (400) listing every problem.
const { ValidationError } = require("../utils/errors");
const { parseDateOnly } = require("../utils/date");
const { parseLatitude, parseLongitude } = require("./common");

function validateBeatPlanRequest(params, query) {
  const errors = [];
  const { repId } = params;
  const { date, lat, lng } = query;

  // date: required, real calendar date in YYYY-MM-DD form.
  if (date === undefined || date === "") {
    errors.push("date is required (format YYYY-MM-DD)");
  } else if (typeof date !== "string" || !parseDateOnly(date)) {
    errors.push("date must be a valid date in YYYY-MM-DD format");
  }

  // lat/lng: optional, but only as a pair.
  let startLocation = null;
  const hasLat = lat !== undefined;
  const hasLng = lng !== undefined;

  if (hasLat !== hasLng) {
    errors.push("lat and lng must be provided together");
  } else if (hasLat && hasLng) {
    const latitude = parseLatitude(lat);
    const longitude = parseLongitude(lng);
    if (latitude.error) errors.push(latitude.error);
    if (longitude.error) errors.push(longitude.error);
    if (!latitude.error && !longitude.error) {
      startLocation = { lat: latitude.value, lng: longitude.value };
    }
  }

  if (errors.length > 0) {
    throw new ValidationError("Invalid beat plan request", errors);
  }

  return { repId, date, startLocation };
}

module.exports = { validateBeatPlanRequest };
