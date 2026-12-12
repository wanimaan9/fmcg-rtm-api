// Small reusable checks for untrusted input. Each returns an error message
// string, or null if the value is fine, so callers can collect several
// problems and report them all at once.

/**
 * Parses a latitude/longitude that may arrive as a number (JSON body)
 * or as a string (query string). Returns { value, error }.
 */
function parseCoordinate(rawValue, fieldName, min, max) {
  const isBlankString = typeof rawValue === "string" && rawValue.trim() === "";
  const isAcceptedType = typeof rawValue === "number" || typeof rawValue === "string";

  // Number("") is 0, a valid coordinate, so blank strings must be rejected explicitly.
  if (!isAcceptedType || isBlankString) {
    return { value: null, error: `${fieldName} must be a number` };
  }

  const value = Number(rawValue);
  if (!Number.isFinite(value)) {
    return { value: null, error: `${fieldName} must be a number` };
  }
  if (value < min || value > max) {
    return { value: null, error: `${fieldName} must be between ${min} and ${max}` };
  }
  return { value, error: null };
}

/** Returns an error message unless value is a non-empty string (e.g. an id). */
function checkRequiredString(value, fieldName) {
  if (value === undefined || value === null) return `${fieldName} is required`;
  if (typeof value !== "string" || value.trim() === "") return `${fieldName} must be a non-empty string`;
  return null;
}

/** True for {...} objects; false for null, arrays, strings and numbers. */
function isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const parseLatitude =(rawValue, fieldName = "lat") => parseCoordinate(rawValue, fieldName, -90, 90);
const parseLongitude = (rawValue, fieldName = "lng") => parseCoordinate(rawValue, fieldName, -180, 180);

module.exports = { parseLatitude, parseLongitude, checkRequiredString, isPlainObject };
