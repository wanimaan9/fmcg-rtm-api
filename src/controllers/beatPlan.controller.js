// HTTP layer for API 1. Translates the request into a service call and the
// result into a response. No business rules here.

class BeatPlanController {
  constructor({ beatPlanService }) {
    this.beatPlanService = beatPlanService;
  }

  // Arrow-function class field: `this` stays bound to the controller even
  // when Express calls the method on its own (router.get(path, controller.getBeatPlan)).
  getBeatPlan = async (req, res) => {
    const { repId } = req.params;
    const { date, lat, lng } = req.query;

    const beatPlan = await this.beatPlanService.getBeatPlan(repId, { date, lat, lng });
    res.status(200).json(beatPlan);
  };
}

module.exports = BeatPlanController;
