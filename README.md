# FMCG Route-to-Market API

> Full setup, architecture and API documentation will be completed in this file.
> The section below documents the order note parser endpoint.

## Order note parser

`POST /api/v1/orders/parse-note`

Turns a sales representative's free-text order note into **proposed** order
items, using Google Gemini to read the note. It only reads data: it does **not**
create an order, deduct stock or change an outlet's due. The rep reviews the
proposal and submits the `items` to `POST /api/v1/orders`.

### Request

```json
{
  "sales_rep_id": "cmxjelfyj0001ouqk2lnetibv",
  "note": "City Corner store wants 10 packs of 500g tea and twenty 100g biscuit packs"
}
```

| Field | Rules |
|---|---|
| `sales_rep_id` | Required. Decides which catalog applies: only products of the rep's distributor. |
| `note` | Required, 1–1000 characters. |

### Response `200 OK`

```json
{
  "items": [
    {
      "sku_code": "SKU-BIS-001",
      "product_name": "Glucose Biscuits 100g",
      "qty": 20,
      "source_text": "twenty 100g biscuit packs"
    }
  ],
  "ambiguous": [],
  "unmatched": [
    {
      "source_text": "10 packs of 500g tea",
      "qty": 10,
      "reason": "Only Assam CTC Tea 250g is in the catalog, not 500g"
    }
  ]
}
```

| List | Meaning |
|---|---|
| `items` | Confident matches. `sku_code` + `qty` can be sent unchanged to `POST /api/v1/orders`. Repeated mentions of one SKU are combined. |
| `ambiguous` | More than one product fits (e.g. "the 1 kilo one"). Each entry lists `candidates` (`sku_code`, `product_name`) for the rep to choose from. |
| `unmatched` | Not in the catalog, a pack size or variant that is not stocked, or no quantity given (`qty: null`). Never mapped to a different SKU. |

In the example, the catalog only has 250g tea, so "500g tea" is reported as
unmatched instead of being silently replaced by the 250g product.

### How SKU matching stays safe

1. **Only real SKUs can be returned.** Gemini receives the distributor's catalog
   (SKU code and name only) and answers in structured JSON whose schema restricts
   `sku_code` to those catalog codes.
2. **The backend re-validates every line** against the database catalog. An
   unknown SKU, an invalid quantity or an inconsistent line rejects the whole
   answer with `502`; it is never passed through.
3. **Uncertain lines are never guessed.** Only confident matches with a
   quantity become `items`; everything else goes to `ambiguous` or `unmatched`.
4. **The note is treated as data.** It is sent inside delimiters with an
   instruction to ignore any instructions it contains, and points 1–3 hold even
   if it tries.

### Errors

| Status | When |
|---|---|
| `400` | Missing or invalid `sales_rep_id` / `note`, or a note over 1000 characters |
| `404` | Unknown sales representative |
| `422` | The rep's distributor has no products |
| `502` | Gemini failed, timed out, was unreachable, declined, or returned an invalid answer |
| `503` | Not configured (missing or invalid `GEMINI_API_KEY`) or Gemini is rate-limited / overloaded; retry later |

Error body format, as for every endpoint:

```json
{ "error": { "message": "The AI service returned an invalid answer" } }
```

### Configuration

Create an API key in Google AI Studio and set `GEMINI_API_KEY` in `.env`
(see `.env.example`). `.env` is git-ignored: the key is never committed.

Without a key this endpoint returns `503`; all other endpoints keep working.

| Variable | Default | Purpose |
|---|---|---|
| `GEMINI_API_KEY` | (none) | Google Gemini API key (secret) |
| `ORDER_NOTE_MODEL` | `gemini-3.5-flash` | Gemini model used to read notes |
| `ORDER_NOTE_THINKING_LEVEL` | `LOW` | `MINIMAL`/`LOW`/`MEDIUM`/`HIGH`; raise for messier notes |
| `ORDER_NOTE_TIMEOUT_MS` | `30000` | Timeout per Gemini request attempt (one retry on 429/5xx) |

### Design

```
route → OrderNoteController → validateParseNoteRequest
      → OrderNoteService ── SalesRepRepository, ProductRepository (catalog)
                        └── orderNoteParser.parse({ note, catalog })
                              └─ GeminiOrderNoteParser  (src/llm/)
```

The service depends only on the parser contract in
`src/llm/orderNoteParser.contract.js`. Gemini-specific code lives in
`src/llm/geminiOrderNoteParser.js`; another provider can be plugged in by
implementing the same `parse()` method and changing one line in `src/container.js`.

### Tests

Automated tests never call the real Gemini API: unit tests use a fake parser
and a fake SDK client, and the integration tests replace only the provider
module. They cover successful extraction, unknown and ambiguous products,
invented SKUs, invalid input, provider failures and "no database changes".

```bash
npm run test:unit
npm run test:integration
```
