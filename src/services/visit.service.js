// Business logic for API 2: Store Visit Check-in.
const { NotFoundError, ValidationError } = require("../utils/errors");
const { haversineDistanceMeters } = require("../utils/geo");

// Business rule: a rep must be within this distance of the outlet's
// registered location to check in. Inclusive: exactly 500 m is allowed.
const GEOFENCE_RADIUS_METERS = 500;

class VisitService {
  constructor({ salesRepRepository, outletRepository, visitRepository }) {
    this.salesRepRepository = salesRepRepository;
    this.outletRepository = outletRepository;
    this.visitRepository = visitRepository;
  }

  /**
   * @param {{ salesRepId: string, outletId: string, location: { lat: number, lng: number } }} input
   *   already validated by the controller layer
   * @returns the saved Visit
   */
  async checkIn({ salesRepId, outletId, location }) {
    // 1. Both the rep and the outlet must exist. Looked up in parallel because
    //    neither query depends on the other.
    const [salesRep, outlet] = await Promise.all([
      this.salesRepRepository.findById(salesRepId),
      this.outletRepository.findById(outletId),
    ]);
    if (!salesRep) {
      throw new NotFoundError(`Sales representative ${salesRepId} not found`);
    }
    if (!outlet) {
      throw new NotFoundError(`Outlet ${outletId} not found`);
    }

    // 2. How far is the rep's phone from the outlet's registered location?
    const distanceMeters = haversineDistanceMeters(location, outlet);

    // 3. Geofence rule. Compare the EXACT distance (never a rounded one).
    if (distanceMeters > GEOFENCE_RADIUS_METERS) {
      // Rounded to 0.1 m for display, but never shown as <= 500: a rejected
      // 500.04 m would otherwise display as "500 m", which reads as allowed.
      // (Math.ceil is NOT used: it turns float noise like 800.0000000001 into 800.1.)
      const displayDistance = Math.max(
        Math.round(distanceMeters * 10) / 10,
        GEOFENCE_RADIUS_METERS + 0.1
      );
      // The assignment requires HTTP 400 for a check-in outside the geofence.
      throw new ValidationError(
        `Check-in rejected: you are ${displayDistance} m from ${outlet.name}; ` +
          `check-in is allowed within ${GEOFENCE_RADIUS_METERS} m`,
        {
          distance_meters: displayDistance,
          allowed_radius_meters: GEOFENCE_RADIUS_METERS,
        }
      );
    }

    // 4. Inside the geofence: record the visit (the time is set by the database).
    return this.visitRepository.create({
      salesRepId,
      outletId,
      lat: location.lat,
      lng: location.lng,
      distanceMeters,
    });
  }
}

module.exports = VisitService;
module.exports.GEOFENCE_RADIUS_METERS = GEOFENCE_RADIUS_METERS;
