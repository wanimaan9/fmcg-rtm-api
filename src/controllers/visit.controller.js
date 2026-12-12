// HTTP layer for API 2. Validates the body, calls the service, shapes the response.
const { validateCheckInRequest } = require("../validators/visit.validator");

class VisitController {
  constructor({ visitService }) {
    this.visitService = visitService;
  }

  checkIn = async (req, res) => {
    const input = validateCheckInRequest(req.body);
    const visit = await this.visitService.checkIn(input);
    res.status(201).json(toVisitResponse(visit));
  };
}

// Saved Visit (camelCase) -> API response (snake_case).
function toVisitResponse(visit) {
  return {
    id: visit.id,
    sales_rep_id: visit.salesRepId,
    outlet_id: visit.outletId,
    lat: visit.lat,
    lng: visit.lng,
    distance_meters: Math.round(visit.distanceMeters * 10) / 10,
    checked_in_at: visit.checkedInAt.toISOString(),
  };
}

module.exports = VisitController;
