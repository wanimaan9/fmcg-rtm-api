// HTTP layer for API 2.

class VisitController {
  constructor({ visitService }) {
    this.visitService = visitService;
  }

  checkIn = async (req, res) => {
    const visit = await this.visitService.checkIn(req.body);
    res.status(201).json(visit);
  };
}

module.exports = VisitController;
