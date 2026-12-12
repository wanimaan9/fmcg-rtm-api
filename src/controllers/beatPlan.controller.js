// HTTP layer for API 1. Validates the request, calls the service, and shapes
// the JSON response. No business rules here.
const { validateBeatPlanRequest } = require("../validators/beatPlan.validator");

class BeatPlanController {
  constructor({ beatPlanService }) {
    this.beatPlanService = beatPlanService;
  }

  // Arrow-function class field: `this` stays bound to the controller even
  // when Express calls the method on its own (router.get(path, controller.getBeatPlan)).
  getBeatPlan = async (req, res) => {
    const { repId, date, startLocation } = validateBeatPlanRequest(req.params, req.query);

    const beatPlan = await this.beatPlanService.getBeatPlan(repId, { date, startLocation });
    res.status(200).json(toBeatPlanResponse(beatPlan));
  };
}

// Service result (camelCase, Prisma Decimals) -> API response (snake_case, plain numbers).
function toBeatPlanResponse(plan) {
  return {
    sales_rep: { id: plan.salesRep.id, name: plan.salesRep.name },
    date: plan.date,
    day_of_week: plan.dayOfWeek,
    start_location: plan.startLocation,
    beat: plan.beat,
    outlets: plan.outlets.map((outlet) => ({
      id: outlet.id,
      name: outlet.name,
      lat: outlet.lat,
      lng: outlet.lng,
      credit_limit: outlet.creditLimit.toNumber(),
      current_due: outlet.currentDue.toNumber(),
      visited_today: outlet.visitedToday,
      // Rounded for display only; sorting already used the exact value.
      distance_meters: outlet.distanceMeters === null ? null : Math.round(outlet.distanceMeters),
    })),
  };
}

module.exports = BeatPlanController;
