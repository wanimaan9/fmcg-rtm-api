// Geographic helpers. Pure functions: no database, no HTTP, no side effects.

// Mean radius of the Earth in metres (IUGG value). Using metres here means
// every distance this module returns is in metres too.
const EARTH_RADIUS_METERS = 6371000;

// Math.sin/Math.cos work in radians, but GPS coordinates are in degrees.
function toRadians(degrees) {
  return (degrees * Math.PI) / 180;
}

/**
 * Great-circle distance between two GPS points using the Haversine formula.
 *
 * Takes named { lat, lng } objects (not four loose numbers) so callers can't
 * accidentally swap latitude and longitude.
 *
 * Inputs are assumed to be valid numbers in degrees; the API layer validates
 * them before calling this.
 *
 * @param {{ lat: number, lng: number }} from
 * @param {{ lat: number, lng: number }} to
 * @returns {number} distance in metres (not rounded)
 */
function haversineDistanceMeters(from, to) {
  const fromLatRad = toRadians(from.lat);
  const toLatRad = toRadians(to.lat);
  const deltaLatRad = toRadians(to.lat - from.lat);
  const deltaLngRad = toRadians(to.lng - from.lng);

  // a: square of half the straight-line (chord) distance between the points,
  // on a sphere of radius 1. The cos * cos term shrinks the longitude
  // difference as we move away from the equator.
  const a =
    Math.sin(deltaLatRad / 2) ** 2 +
    Math.cos(fromLatRad) * Math.cos(toLatRad) * Math.sin(deltaLngRad / 2) ** 2;

  // c: the angle between the two points as seen from the Earth's centre, in radians.
  // atan2 stays numerically stable for both very small and very large distances.
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  // Arc length = radius * angle.
  return EARTH_RADIUS_METERS * c;
}

module.exports = {
  EARTH_RADIUS_METERS,
  toRadians,
  haversineDistanceMeters,
};
