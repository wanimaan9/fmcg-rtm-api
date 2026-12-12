// Business logic for API 3: Capture Secondary Order (built in Phase 8).
const { NotImplementedError } = require("../utils/errors");

class OrderService {
  async createOrder(/* { salesRepId, outletId, items } */) {
    throw new NotImplementedError("Order creation");
  }
}

module.exports = OrderService;
