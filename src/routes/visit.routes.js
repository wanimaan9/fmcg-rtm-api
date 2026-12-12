const { Router } = require("express");
const { visitController } = require("../container");

const router = Router();

// POST /api/v1/visits/check-in
router.post("/check-in", visitController.checkIn);

module.exports = router;
