// Validates the POST /api/v1/visits/check-in body and converts it into clean
// camelCase values for the service. Throws ValidationError (400) listing every problem.
const { ValidationError } = require("../utils/errors");
const { parseLatitude, parseLongitude, checkRequiredString, isPlainObject } = require("./common");

function validateCheckInRequest(body) {
  // Express 5 leaves req.body undefined when no JSON body was sent.
  if (!isPlainObject(body)) {
    throw new ValidationError("Request body must be a JSON object", [
      "Send sales_rep_id, outlet_id, lat and lng as JSON",
    ]);
  }

  const errors = [];

  const repIdError = checkRequiredString(body.sales_rep_id, "sales_rep_id");
  if (repIdError) errors.push(repIdError);

  const outletIdError = checkRequiredString(body.outlet_id, "outlet_id");
  if (outletIdError) errors.push(outletIdError);

  // Unlike the beat plan, coordinates are required here: no GPS, no check-in.
  const latitude = body.lat === undefined ? { error: "lat is required" } : parseLatitude(body.lat);
  const longitude = body.lng === undefined ? { error: "lng is required" } : parseLongitude(body.lng);
  if (latitude.error) errors.push(latitude.error);
  if (longitude.error) errors.push(longitude.error);

  if (errors.length > 0) {
    throw new ValidationError("Invalid check-in request", errors);
  }

  return {
    salesRepId: body.sales_rep_id.trim(),
    outletId: body.outlet_id.trim(),
    location: { lat: latitude.value, lng: longitude.value },
  };
}

module.exports = { validateCheckInRequest };
