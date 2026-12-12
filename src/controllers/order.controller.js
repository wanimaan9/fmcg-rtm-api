// HTTP layer for API 3.

class OrderController {
  constructor({ orderService }) {
    this.orderService = orderService;
  }

  createOrder = async (req, res) => {
    const order = await this.orderService.createOrder(req.body);
    res.status(201).json(order);
  };
}

module.exports = OrderController;
