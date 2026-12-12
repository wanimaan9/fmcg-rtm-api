// HTTP layer for API 3. Validates the body, calls the service, shapes the response.
const { validateCreateOrderRequest } = require("../validators/order.validator");

class OrderController {
  constructor({ orderService }) {
    this.orderService = orderService;
  }

  createOrder = async (req, res) => {
    const input = validateCreateOrderRequest(req.body);
    const result = await this.orderService.createOrder(input);
    res.status(201).json(toOrderResponse(result));
  };
}

// Service result (camelCase, Decimals) -> API response (snake_case, numbers).
function toOrderResponse({ order, lines, outlet }) {
  const availableCredit = outlet.creditLimit.sub(outlet.currentDue);
  return {
    id: order.id,
    status: order.status,
    sales_rep_id: order.salesRepId,
    outlet_id: order.outletId,
    total_amount: order.totalAmount.toNumber(),
    created_at: order.createdAt.toISOString(),
    items: lines.map((line) => ({
      sku_code: line.skuCode,
      name: line.name,
      qty: line.qty,
      unit_price: line.unitPrice.toNumber(),
      line_total: line.lineTotal.toNumber(),
    })),
    outlet_credit: {
      credit_limit: outlet.creditLimit.toNumber(),
      current_due: outlet.currentDue.toNumber(),
      available_credit: availableCredit.toNumber(),
    },
  };
}

module.exports = OrderController;
