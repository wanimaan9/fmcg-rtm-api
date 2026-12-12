const { Router } = require("express");
const { beatPlanController } = require("../container");

const router = Router();

// GET /api/v1/reps/:repId/beat-plan?date=YYYY-MM-DD&lat=..&lng=..
router.get("/:repId/beat-plan", beatPlanController.getBeatPlan);

module.exports = router;
