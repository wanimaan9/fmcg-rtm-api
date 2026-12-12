// POST /api/v1/orders/parse-note through Express against the test database.
// Only the Gemini provider is replaced (jest.mock), so these tests make no
// paid API calls; everything else (routes, validation, service, Prisma) is real.
const request = require("supertest");
const { UpstreamServiceError, ServiceUnavailableError } = require("../../src/utils/errors");

// Variables used inside a jest.mock factory must start with "mock".
const mockParse = jest.fn();
jest.mock("../../src/llm/geminiOrderNoteParser", () =>
  jest.fn().mockImplementation(() => ({ parse: (...args) => mockParse(...args) }))
);

const app = require("../../src/app");
const { prisma, resetDatabase, snapshotDatabase, findRepByPhone } = require("../helpers/db");
const { RAHUL_PHONE, GUPTA } = require("../helpers/fixtures");

let rahul;

beforeEach(async () => {
  await resetDatabase();
  rahul = await findRepByPhone(RAHUL_PHONE);
  mockParse.mockReset();
});

afterAll(() => prisma.$disconnect());

const parseNote = (body) => request(app).post("/api/v1/orders/parse-note").send(body);
const line = (overrides) => ({ qty: 1, status: "matched", sku_code: "NONE", candidate_skus: [], reason: "", ...overrides });

const EXAMPLE_NOTE = "City Corner store wants 10 packs of 500g tea and twenty 100g biscuit packs";

describe("POST /api/v1/orders/parse-note", () => {
  test("extracts items, keeps an unstocked pack size unmatched, and changes nothing in the database", async () => {
    mockParse.mockResolvedValue({
      lines: [
        line({ product_text: "10 packs of 500g tea", qty: 10, status: "unknown", reason: "Only 250g tea is in the catalog" }),
        line({ product_text: "twenty 100g biscuit packs", qty: 20, sku_code: "SKU-BIS-001" }),
      ],
    });
    const before = await snapshotDatabase();

    const response = await parseNote({ sales_rep_id: rahul.id, note: EXAMPLE_NOTE });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      items: [
        { sku_code: "SKU-BIS-001", product_name: "Glucose Biscuits 100g", qty: 20, source_text: "twenty 100g biscuit packs" },
      ],
      ambiguous: [],
      unmatched: [{ source_text: "10 packs of 500g tea", qty: 10, reason: "Only 250g tea is in the catalog" }],
    });
    // Parsing proposes; it never creates orders or touches stock or dues.
    expect(await snapshotDatabase()).toEqual(before);
  });

  test("gives the parser the note and the rep's real catalog from the database", async () => {
    mockParse.mockResolvedValue({ lines: [] });

    await parseNote({ sales_rep_id: rahul.id, note: EXAMPLE_NOTE });

    const { note, catalog } = mockParse.mock.calls[0][0];
    expect(note).toBe(EXAMPLE_NOTE);
    expect(catalog.map((product) => product.skuCode)).toEqual([
      "SKU-BIS-001",
      "SKU-DET-004",
      "SKU-NDL-002",
      "SKU-OIL-005",
      "SKU-TEA-003",
    ]);
  });

  test("returns ambiguous products with their candidates", async () => {
    mockParse.mockResolvedValue({
      lines: [
        line({
          product_text: "3 packs of the 1 kilo one",
          qty: 3,
          status: "ambiguous",
          candidate_skus: ["SKU-DET-004", "SKU-OIL-005"],
          reason: "Detergent 1kg or mustard oil 1L",
        }),
      ],
    });

    const response = await parseNote({ sales_rep_id: rahul.id, note: "3 packs of the 1 kilo one" });

    expect(response.status).toBe(200);
    expect(response.body.items).toEqual([]);
    expect(response.body.ambiguous[0].candidates).toEqual([
      { sku_code: "SKU-DET-004", product_name: "Detergent Powder 1kg" },
      { sku_code: "SKU-OIL-005", product_name: "Kachi Ghani Mustard Oil 1L" },
    ]);
  });

  test("returns unknown products as unmatched", async () => {
    mockParse.mockResolvedValue({
      lines: [line({ product_text: "5 shampoo bottles", qty: 5, status: "unknown", reason: "Not in catalog" })],
    });

    const response = await parseNote({ sales_rep_id: rahul.id, note: "5 shampoo bottles" });

    expect(response.status).toBe(200);
    expect(response.body.items).toEqual([]);
    expect(response.body.unmatched).toEqual([{ source_text: "5 shampoo bottles", qty: 5, reason: "Not in catalog" }]);
  });

  test("an invented SKU from the model is rejected with 502, never returned", async () => {
    mockParse.mockResolvedValue({ lines: [line({ product_text: "10 tea", qty: 10, sku_code: "SKU-TEA-500G" })] });

    const response = await parseNote({ sales_rep_id: rahul.id, note: "10 tea" });

    expect(response.status).toBe(502);
    expect(response.body).toEqual({ error: { message: "The AI service returned an invalid answer" } });
  });

  test.each([
    ["the provider failing", new UpstreamServiceError("The AI service timed out"), 502],
    ["missing credentials", new ServiceUnavailableError("Order note parsing is not configured"), 503],
  ])("reports %s with the right status", async (_label, failure, status) => {
    mockParse.mockRejectedValue(failure);

    const response = await parseNote({ sales_rep_id: rahul.id, note: "10 biscuits" });

    expect(response.status).toBe(status);
    expect(response.body.error.message).toBe(failure.message);
  });

  test("invalid input is rejected with 400 before any AI call", async () => {
    const missingNote = await parseNote({ sales_rep_id: rahul.id });
    const tooLong = await parseNote({ sales_rep_id: rahul.id, note: "x".repeat(1001) });

    expect(missingNote.status).toBe(400);
    expect(tooLong.status).toBe(400);
    expect(mockParse).not.toHaveBeenCalled();
  });

  test("unknown rep is 404 before any AI call", async () => {
    const response = await parseNote({ sales_rep_id: "no-such-rep", note: "10 biscuits" });

    expect(response.status).toBe(404);
    expect(mockParse).not.toHaveBeenCalled();
  });

  test("the proposed items can be submitted unchanged to POST /api/v1/orders", async () => {
    mockParse.mockResolvedValue({
      lines: [
        line({ product_text: "twenty biscuit packs", qty: 20, sku_code: "SKU-BIS-001" }),
        line({ product_text: "2 tea packets", qty: 2, sku_code: "SKU-TEA-003" }),
      ],
    });
    await request(app)
      .post("/api/v1/visits/check-in")
      .send({ sales_rep_id: rahul.id, outlet_id: GUPTA.id, lat: GUPTA.lat, lng: GUPTA.lng })
      .expect(201);

    const parsed = await parseNote({ sales_rep_id: rahul.id, note: "twenty biscuit packs and 2 tea packets" });
    const items = parsed.body.items.map(({ sku_code, qty }) => ({ sku_code, qty }));
    const order = await request(app).post("/api/v1/orders").send({ sales_rep_id: rahul.id, outlet_id: GUPTA.id, items });

    expect(order.status).toBe(201);
    expect(order.body.total_amount).toBe(20 * 10 + 2 * 145);
  });
});
