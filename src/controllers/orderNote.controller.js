// HTTP layer for POST /api/v1/orders/parse-note.
const { validateParseNoteRequest } = require("../validators/orderNote.validator");

class OrderNoteController {
  constructor({ orderNoteService }) {
    this.orderNoteService = orderNoteService;
  }

  // 200 (not 201): nothing is created. The response is a proposal only.
  parseNote = async (req, res) => {
    const input = validateParseNoteRequest(req.body);
    const result = await this.orderNoteService.parseNote(input);
    res.status(200).json(toParseNoteResponse(result));
  };
}

// Service result (camelCase) -> API response (snake_case).
// `items` has exactly the shape POST /api/v1/orders accepts (sku_code + qty),
// plus product_name and source_text so the rep can check the match.
function toParseNoteResponse({ items, ambiguous, unmatched }) {
  return {
    items: items.map((item) => ({
      sku_code: item.skuCode,
      product_name: item.name,
      qty: item.qty,
      source_text: item.sourceTexts.join("; "),
    })),
    ambiguous: ambiguous.map((line) => ({
      source_text: line.sourceText,
      qty: line.qty,
      reason: line.reason,
      candidates: line.candidates.map((product) => ({ sku_code: product.skuCode, product_name: product.name })),
    })),
    unmatched: unmatched.map((line) => ({
      source_text: line.sourceText,
      qty: line.qty,
      reason: line.reason,
    })),
  };
}

module.exports = OrderNoteController;
