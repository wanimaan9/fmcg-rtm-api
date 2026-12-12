// The contract between OrderNoteService and ANY order note parser provider.
//
// A parser is any object with:
//     parse({ note: string, catalog: [{ skuCode, name }] }) -> Promise<{ lines: Line[] }>
// where each Line is:
//     {
//       product_text:   string    words from the note describing the product
//       qty:            integer   0 = the note gave no quantity
//       status:         "matched" | "ambiguous" | "unknown"
//       sku_code:       string    a catalog code when matched, otherwise NO_SKU
//       candidate_skus: string[]  catalog codes when ambiguous, otherwise []
//       reason:         string    why a line is not matched ("" when matched)
//     }
//
// Providers must not be trusted to follow this: the service validates every line.

const NO_SKU = "NONE";
const MATCH_STATUSES = ["matched", "ambiguous", "unknown"];

module.exports = { NO_SKU, MATCH_STATUSES };
