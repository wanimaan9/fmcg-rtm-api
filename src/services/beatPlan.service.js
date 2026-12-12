// Business logic for API 1: Daily Beat Plan.
// Services never touch req/res: they take plain values and return plain data,
// or throw an AppError.
const { NotFoundError, NotImplementedError } = require("../utils/errors");

class BeatPlanService {
  constructor({ salesRepRepository }) {
    this.salesRepRepository = salesRepRepository;
  }

  async getBeatPlan(repId /* , { date, lat, lng } in Phase 6 */) {
    const salesRep = await this.salesRepRepository.findById(repId);
    if (!salesRep) {
      throw new NotFoundError(`Sales representative ${repId} not found`);
    }

    // Phase 6: weekday from date, beat lookup, distances, sorting, visited_today.
    throw new NotImplementedError("Beat plan");
  }
}

module.exports = BeatPlanService;
