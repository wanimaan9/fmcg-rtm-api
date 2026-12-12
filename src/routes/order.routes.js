const { Router } = require("express");
const { orderController, orderNoteController } = require("../container");

const router = Router();

// POST /api/v1/orders
router.post("/", orderController.createOrder);

// POST /api/v1/orders/parse-note  (proposes items from a free-text note; creates nothing)
router.post("/parse-note", orderNoteController.parseNote);

module.exports = router;
