// Business logic for POST /api/v1/orders/parse-note.
//
// Turns a rep's free-text order note into PROPOSED order items. It only reads
// from the database: no order is created, no stock or outlet due changes.
// The rep reviews the proposal and submits it to POST /api/v1/orders.
//
// The parser's answer is treated as UNTRUSTED input: every line is validated
// against the database catalog before anything is returned.
const { NotFoundError, BusinessRuleError, UpstreamServiceError } = require("../utils/errors");
const { NO_SKU, MATCH_STATUSES } = require("../llm/orderNoteParser.contract");
const { MAX_ITEMS_PER_ORDER, MAX_QTY_PER_ITEM } = require("../validators/order.validator");

const MAX_PRODUCT_TEXT_LENGTH = 200;

class OrderNoteService {
  constructor({ salesRepRepository, productRepository, orderNoteParser }) {
    this.salesRepRepository = salesRepRepository;
    this.productRepository = productRepository;
    this.orderNoteParser = orderNoteParser;
  }

  /**
   * @param {{ salesRepId: string, note: string }} input  already validated
   * @returns {{ items, ambiguous, unmatched }}
   */
  async parseNote({ salesRepId, note }) {
    // 1. The rep decides WHICH catalog applies: only their distributor's products.
    const salesRep = await this.salesRepRepository.findById(salesRepId);
    if (!salesRep) {
      throw new NotFoundError(`Sales representative ${salesRepId} not found`);
    }

    const catalog = await this.productRepository.findCatalogByDistributor(salesRep.distributorId);
    if (catalog.length === 0) {
      // Nothing to match against: don't pay for an AI call.
      throw new BusinessRuleError("No products are available for this sales representative's distributor");
    }

    // 2. Ask the parser (Gemini, or any provider with the same contract).
    const parsed = await this.orderNoteParser.parse({ note, catalog });

    // 3. Validate and map. Throws UpstreamServiceError (502) if the answer breaks the contract.
    return interpretParsedLines(parsed, catalog);
  }
}

/**
 * Checks every line against the real catalog and sorts it into:
 *   items     - confident matches, ready for POST /api/v1/orders
 *   ambiguous - the rep must choose between candidate SKUs
 *   unmatched - not in the catalog, a size/variant we don't stock, or no quantity
 */
function interpretParsedLines(parsed, catalog) {
  const productBySku = new Map(catalog.map((product) => [product.skuCode, product]));

  if (!isPlainObject(parsed) || !Array.isArray(parsed.lines)) {
    throw invalidAnswer("answer has no lines array");
  }
  if (parsed.lines.length > MAX_ITEMS_PER_ORDER) {
    throw invalidAnswer(`answer has more than ${MAX_ITEMS_PER_ORDER} lines`);
  }

  const itemsBySku = new Map(); // keyed by SKU so repeated mentions are combined
  const ambiguous = [];
  const unmatched = [];

  parsed.lines.forEach((line, index) => {
    const problem = findProblemWithLine(line, productBySku);
    if (problem) throw invalidAnswer(`line ${index}: ${problem}`);

    const sourceText = line.product_text.trim();
    const qty = line.qty === 0 ? null : line.qty; // 0 means "not stated in the note"

    if (line.status === "matched") {
      if (qty === null) {
        unmatched.push({ sourceText, qty, reason: "Quantity not stated in the note" });
        return;
      }
      const existing = itemsBySku.get(line.sku_code);
      if (existing) {
        // Same product mentioned twice: combine, because POST /orders rejects duplicate SKUs.
        existing.qty += qty;
        existing.sourceTexts.push(sourceText);
      } else {
        const product = productBySku.get(line.sku_code);
        itemsBySku.set(line.sku_code, { skuCode: product.skuCode, name: product.name, qty, sourceTexts: [sourceText] });
      }
    } else if (line.status === "ambiguous") {
      const candidates = [...new Set(line.candidate_skus)].map((skuCode) => productBySku.get(skuCode));
      ambiguous.push({ sourceText, qty, candidates, reason: line.reason.trim() || "More than one product matches" });
    } else {
      unmatched.push({ sourceText, qty, reason: line.reason.trim() || "No matching product in the catalog" });
    }
  });

  return { items: [...itemsBySku.values()], ambiguous, unmatched };
}

/** Returns a description of what is wrong with one parser line, or null if it is valid. */
function findProblemWithLine(line, productBySku) {
  if (!isPlainObject(line)) return "not an object";

  const { product_text: productText, qty, status, sku_code: skuCode, candidate_skus: candidates, reason } = line;

  if (typeof productText !== "string" || productText.trim() === "" || productText.length > MAX_PRODUCT_TEXT_LENGTH) {
    return "invalid product_text";
  }
  if (!Number.isInteger(qty) || qty < 0 || qty > MAX_QTY_PER_ITEM) {
    return `invalid qty ${JSON.stringify(qty)}`;
  }
  if (!MATCH_STATUSES.includes(status)) {
    return `invalid status ${JSON.stringify(status)}`;
  }
  if (typeof reason !== "string") {
    return "invalid reason";
  }
  if (!Array.isArray(candidates)) {
    return "candidate_skus is not a list";
  }

  // The rule that matters most: every SKU code must exist in THIS catalog.
  // An invented or foreign code is rejected outright, never passed through.
  const unknownCandidate = candidates.find((code) => !productBySku.has(code));
  if (unknownCandidate !== undefined) {
    return `candidate SKU ${JSON.stringify(unknownCandidate)} is not in the catalog`;
  }

  if (status === "matched") {
    if (!productBySku.has(skuCode)) return `SKU ${JSON.stringify(skuCode)} is not in the catalog`;
  } else if (skuCode !== NO_SKU) {
    return `a ${status} line must not carry a SKU (got ${JSON.stringify(skuCode)})`;
  }

  if (status === "ambiguous" && new Set(candidates).size < 2) {
    return "an ambiguous line needs at least two different candidate SKUs";
  }
  return null;
}

function invalidAnswer(detail) {
  // The detail goes to the server log (via `cause`); the client gets a generic message.
  return new UpstreamServiceError("The AI service returned an invalid answer", {
    cause: new Error(`Order note parser contract violation: ${detail}`),
  });
}

function isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

module.exports = OrderNoteService;
module.exports.interpretParsedLines = interpretParsedLines;
