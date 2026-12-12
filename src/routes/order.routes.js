const { Router } = require("express");
const { orderController } = require("../container");

const router = Router();

// POST /api/v1/orders
router.post("/", orderController.createOrder);

module.exports = router;
