// Version 1 of the API. Each resource gets its own router file;
// this file only decides which URL prefix each router lives under.
const { Router } = require("express");

const repRoutes = require("./rep.routes");
const visitRoutes = require("./visit.routes");
const orderRoutes = require("./order.routes");

const router = Router();

router.use("/reps", repRoutes);
router.use("/visits", visitRoutes);
router.use("/orders", orderRoutes);

module.exports = router;
