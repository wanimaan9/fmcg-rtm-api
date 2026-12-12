// Business logic for API 2: Store Visit Check-in (built in Phase 7).
const { NotImplementedError } = require("../utils/errors");

class VisitService {
  async checkIn(/* { salesRepId, outletId, lat, lng } */) {
    throw new NotImplementedError("Visit check-in");
  }
}

module.exports = VisitService;
