// Business logic for API 1: Daily Beat Plan.
// Services never touch req/res: they take plain values and return plain data,
// or throw an AppError.
const { NotFoundError } = require("../utils/errors");
const { getDayOfWeek, getDayRangeUtc } = require("../utils/date");
const { haversineDistanceMeters } = require("../utils/geo");

class BeatPlanService {
  constructor({ salesRepRepository, beatRepository, visitRepository, utcOffsetMinutes }) {
    this.salesRepRepository = salesRepRepository;
    this.beatRepository = beatRepository;
    this.visitRepository = visitRepository;
    this.utcOffsetMinutes = utcOffsetMinutes;
  }

  /**
   * @param {string} repId
   * @param {{ date: string, startLocation: { lat: number, lng: number } | null }} options
   *   already validated by the controller layer
   */
  async getBeatPlan(repId, { date, startLocation }) {
    // 1. The rep must exist (404 otherwise).
    const salesRep = await this.salesRepRepository.findById(repId);
    if (!salesRep) {
      throw new NotFoundError(`Sales representative ${repId} not found`);
    }

    // 2. Which weekday is the requested date?
    const dayOfWeek = getDayOfWeek(date);

    // 3. The beat for that weekday, outlets included (one query).
    const beat = await this.beatRepository.findByRepAndDayWithOutlets(salesRep.id, dayOfWeek);

    const plan = { salesRep, date, dayOfWeek, startLocation, beat: null, outlets: [] };
    if (!beat) {
      // Nothing scheduled: not an error, just an empty plan.
      return plan;
    }

    // 4. Which outlets were already visited on that date (one query for all).
    const visitedOutletIds = await this.visitRepository.findVisitedOutletIds(
      salesRep.id,
      beat.outlets.map((outlet) => outlet.id),
      getDayRangeUtc(date, this.utcOffsetMinutes)
    );

    // 5. Add distance + visited flag to each outlet, then sort.
    const outlets = beat.outlets.map((outlet) => ({
      ...outlet,
      visitedToday: visitedOutletIds.has(outlet.id),
      distanceMeters: startLocation ? haversineDistanceMeters(startLocation, outlet) : null,
    }));
    outlets.sort(startLocation ? byDistanceThenName : byName);

    return { ...plan, beat: { id: beat.id, name: beat.name }, outlets };
  }
}

// Comparators for Array#sort: negative = a first, positive = b first.
function byName(a, b) {
  return a.name.localeCompare(b.name);
}

function byDistanceThenName(a, b) {
  // Ties (same distance) fall back to name so the order is always predictable.
  return a.distanceMeters - b.distanceMeters || byName(a, b);
}

module.exports = BeatPlanService;
