// OrderNoteService with a FAKE parser: no AI calls, no database.
// The fake returns exactly the lines each test needs, including broken ones,
// to prove the service never passes an invalid or invented SKU through.
const OrderNoteService = require("../../src/services/orderNote.service");
const { NotFoundError, BusinessRuleError, UpstreamServiceError } = require("../../src/utils/errors");

const REP = { id: "rep-1", distributorId: "dist-1" };
const CATALOG = [
  { skuCode: "SKU-BIS-001", name: "Glucose Biscuits 100g" },
  { skuCode: "SKU-NDL-002", name: "Instant Masala Noodles 70g" },
  { skuCode: "SKU-TEA-003", name: "Assam CTC Tea 250g" },
  { skuCode: "SKU-DET-004", name: "Detergent Powder 1kg" },
  { skuCode: "SKU-OIL-005", name: "Kachi Ghani Mustard Oil 1L" },
];

// Builds one parser line with sensible defaults.
const line = (overrides) => ({
  product_text: "something",
  qty: 1,
  status: "matched",
  sku_code: "SKU-BIS-001",
  candidate_skus: [],
  reason: "",
  ...overrides,
});

function buildService({ lines, parseImpl, catalog = CATALOG, rep = REP } = {}) {
  const orderNoteParser = { parse: jest.fn(parseImpl || (async () => ({ lines }))) };
  const productRepository = { findCatalogByDistributor: jest.fn(async () => catalog) };
  const service = new OrderNoteService({
    salesRepRepository: { findById: async (id) => (rep && id === rep.id ? rep : null) },
    productRepository,
    orderNoteParser,
  });
  return { service, orderNoteParser, productRepository };
}

const parse = (service, note = "a note") => service.parseNote({ salesRepId: REP.id, note });

describe("OrderNoteService.parseNote: successful extraction", () => {
  test("returns matched lines as items with catalog names", async () => {
    const { service } = buildService({
      lines: [
        line({ product_text: "twenty 100g biscuit packs", qty: 20, sku_code: "SKU-BIS-001" }),
        line({ product_text: "5 masala noodles", qty: 5, sku_code: "SKU-NDL-002" }),
      ],
    });

    const result = await parse(service);

    expect(result.items).toEqual([
      { skuCode: "SKU-BIS-001", name: "Glucose Biscuits 100g", qty: 20, sourceTexts: ["twenty 100g biscuit packs"] },
      { skuCode: "SKU-NDL-002", name: "Instant Masala Noodles 70g", qty: 5, sourceTexts: ["5 masala noodles"] },
    ]);
    expect(result.ambiguous).toEqual([]);
    expect(result.unmatched).toEqual([]);
  });

  test("sends the note and ONLY the rep's distributor catalog to the parser", async () => {
    const { service, orderNoteParser, productRepository } = buildService({ lines: [] });

    await parse(service, "20 biscuits");

    expect(productRepository.findCatalogByDistributor).toHaveBeenCalledWith("dist-1");
    expect(orderNoteParser.parse).toHaveBeenCalledWith({ note: "20 biscuits", catalog: CATALOG });
  });

  test("combines repeated mentions of the same SKU into one item", async () => {
    const { service } = buildService({
      lines: [
        line({ product_text: "10 biscuits", qty: 10, sku_code: "SKU-BIS-001" }),
        line({ product_text: "another 5 biscuits", qty: 5, sku_code: "SKU-BIS-001" }),
      ],
    });

    const { items } = await parse(service);

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ skuCode: "SKU-BIS-001", qty: 15 });
  });

  test("an empty note result is allowed (nothing recognised)", async () => {
    const { service } = buildService({ lines: [] });
    expect(await parse(service)).toEqual({ items: [], ambiguous: [], unmatched: [] });
  });
});

describe("OrderNoteService.parseNote: unknown and ambiguous products", () => {
  test("puts an unknown product in unmatched, never in items", async () => {
    const { service } = buildService({
      lines: [line({ product_text: "5 shampoo bottles", qty: 5, status: "unknown", sku_code: "NONE", reason: "Not in catalog" })],
    });

    const result = await parse(service);

    expect(result.items).toEqual([]);
    expect(result.unmatched).toEqual([{ sourceText: "5 shampoo bottles", qty: 5, reason: "Not in catalog" }]);
  });

  test("a pack size we don't stock (500g tea vs 250g) stays unmatched", async () => {
    const { service } = buildService({
      lines: [
        line({
          product_text: "10 packs of 500g tea",
          qty: 10,
          status: "unknown",
          sku_code: "NONE",
          reason: "Only Assam CTC Tea 250g is available, not 500g",
        }),
      ],
    });

    const result = await parse(service);

    expect(result.items).toEqual([]);
    expect(result.unmatched[0].reason).toMatch(/250g/);
  });

  test("puts an ambiguous product in ambiguous with full candidate details", async () => {
    const { service } = buildService({
      lines: [
        line({
          product_text: "3 packs of the 1 kilo one",
          qty: 3,
          status: "ambiguous",
          sku_code: "NONE",
          candidate_skus: ["SKU-DET-004", "SKU-OIL-005"],
          reason: "Could be detergent 1kg or mustard oil 1L",
        }),
      ],
    });

    const result = await parse(service);

    expect(result.items).toEqual([]);
    expect(result.ambiguous).toEqual([
      {
        sourceText: "3 packs of the 1 kilo one",
        qty: 3,
        reason: "Could be detergent 1kg or mustard oil 1L",
        candidates: [
          { skuCode: "SKU-DET-004", name: "Detergent Powder 1kg" },
          { skuCode: "SKU-OIL-005", name: "Kachi Ghani Mustard Oil 1L" },
        ],
      },
    ]);
  });

  test("a matched product without a quantity is not proposed as an item", async () => {
    const { service } = buildService({ lines: [line({ product_text: "some biscuits", qty: 0, sku_code: "SKU-BIS-001" })] });

    const result = await parse(service);

    expect(result.items).toEqual([]);
    expect(result.unmatched).toEqual([{ sourceText: "some biscuits", qty: null, reason: "Quantity not stated in the note" }]);
  });
});

describe("OrderNoteService.parseNote: the parser's answer is never trusted", () => {
  test.each([
    ["an invented SKU", [line({ sku_code: "SKU-TEA-500G" })]],
    ["an invented candidate SKU", [line({ status: "ambiguous", sku_code: "NONE", candidate_skus: ["SKU-TEA-003", "SKU-FAKE-9"] })]],
    ["a matched line without a SKU", [line({ sku_code: "NONE" })]],
    ["an unknown line that carries a SKU", [line({ status: "unknown", sku_code: "SKU-TEA-003" })]],
    ["an ambiguous line with one candidate", [line({ status: "ambiguous", sku_code: "NONE", candidate_skus: ["SKU-TEA-003"] })]],
    ["a fractional quantity", [line({ qty: 2.5 })]],
    ["a negative quantity", [line({ qty: -3 })]],
    ["a quantity as text", [line({ qty: "20" })]],
    ["a huge quantity", [line({ qty: 100001 })]],
    ["an unknown status", [line({ status: "probably" })]],
    ["an empty product_text", [line({ product_text: "  " })]],
    ["a line that is not an object", ["SKU-BIS-001 x 20"]],
  ])("rejects %s with a 502 and returns nothing", async (_label, lines) => {
    const { service } = buildService({ lines });

    const error = await parse(service).catch((e) => e);

    expect(error).toBeInstanceOf(UpstreamServiceError);
    expect(error.statusCode).toBe(502);
    expect(error.message).toBe("The AI service returned an invalid answer");
  });

  test.each([
    ["null", null],
    ["no lines array", { items: [] }],
    ["lines that is not a list", { lines: "none" }],
  ])("rejects an answer with %s", async (_label, answer) => {
    const { service } = buildService({ parseImpl: async () => answer });
    await expect(parse(service)).rejects.toBeInstanceOf(UpstreamServiceError);
  });

  test("one bad line rejects the whole answer, even when other lines are fine", async () => {
    const { service } = buildService({
      lines: [line({ sku_code: "SKU-BIS-001", qty: 20 }), line({ sku_code: "SKU-INVENTED" })],
    });
    await expect(parse(service)).rejects.toBeInstanceOf(UpstreamServiceError);
  });

  test("the contract violation detail is kept for the server log, not the client", async () => {
    const { service } = buildService({ lines: [line({ sku_code: "SKU-TEA-500G" })] });
    const error = await parse(service).catch((e) => e);

    expect(error.message).not.toMatch(/SKU-TEA-500G/);
    expect(error.cause.message).toMatch(/SKU "SKU-TEA-500G" is not in the catalog/);
  });
});

describe("OrderNoteService.parseNote: errors before and during parsing", () => {
  test("unknown rep: 404, and the parser is never called", async () => {
    const { service, orderNoteParser } = buildService({ rep: null, lines: [] });

    await expect(parse(service)).rejects.toBeInstanceOf(NotFoundError);
    expect(orderNoteParser.parse).not.toHaveBeenCalled();
  });

  test("empty catalog: 422, and the (paid) parser is never called", async () => {
    const { service, orderNoteParser } = buildService({ catalog: [], lines: [] });

    await expect(parse(service)).rejects.toBeInstanceOf(BusinessRuleError);
    expect(orderNoteParser.parse).not.toHaveBeenCalled();
  });

  test("a parser failure propagates unchanged (e.g. 502 from the provider)", async () => {
    const failure = new UpstreamServiceError("The AI service timed out");
    const { service } = buildService({ parseImpl: async () => { throw failure; } });

    await expect(parse(service)).rejects.toBe(failure);
  });
});
