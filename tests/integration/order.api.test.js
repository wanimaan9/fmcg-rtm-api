// POST /api/v1/orders, through Express, against the test database.
// Focus: correct database updates on success, and NO partial changes on failure.
const request = require("supertest");
const app = require("../../src/app");
const { prisma, resetDatabase, snapshotDatabase, findRepByPhone } = require("../helpers/db");
const { RAHUL_PHONE, GUPTA, BANSAL } = require("../helpers/fixtures");

const OrderService = require("../../src/services/order.service");
const SalesRepRepository = require("../../src/repositories/salesRep.repository");
const OutletRepository = require("../../src/repositories/outlet.repository");
const VisitRepository = require("../../src/repositories/visit.repository");
const ProductRepository = require("../../src/repositories/product.repository");
const OrderRepository = require("../../src/repositories/order.repository");

let rahul;

beforeEach(async () => {
  await resetDatabase();
  rahul = await findRepByPhone(RAHUL_PHONE);
});

afterAll(() => prisma.$disconnect());

const placeOrder = (outlet, items) =>
  request(app).post("/api/v1/orders").send({ sales_rep_id: rahul.id, outlet_id: outlet.id, items });

async function checkInAt(outlet) {
  const response = await request(app)
    .post("/api/v1/visits/check-in")
    .send({ sales_rep_id: rahul.id, outlet_id: outlet.id, lat: outlet.lat, lng: outlet.lng });
  expect(response.status).toBe(201);
}

describe("POST /api/v1/orders: success", () => {
  test("creates the order and updates stock and outlet due", async () => {
    await checkInAt(GUPTA);
    const before = await snapshotDatabase();

    const response = await placeOrder(GUPTA, [
      { sku_code: "SKU-BIS-001", qty: 24 }, // 24 x 10.00  =   240.00
      { sku_code: "SKU-TEA-003", qty: 10 }, // 10 x 145.00 = 1,450.00
    ]);

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({
      status: "CONFIRMED",
      total_amount: 1690,
      outlet_credit: { credit_limit: 50000, current_due: 14190, available_credit: 35810 },
    });

    const after = await snapshotDatabase();
    expect(after.stock["SKU-BIS-001"]).toBe(before.stock["SKU-BIS-001"] - 24);
    expect(after.stock["SKU-TEA-003"]).toBe(before.stock["SKU-TEA-003"] - 10);
    expect(after.dues[GUPTA.id]).toBe("14190.00");
    expect(after.orders).toBe(1);
    expect(after.orderItems).toBe(2);

    // The order items store a snapshot of SKU, quantity and price.
    const items = await prisma.orderItem.findMany({ where: { orderId: response.body.id }, orderBy: { skuCode: "asc" } });
    expect(items.map((i) => [i.skuCode, i.qty, i.unitPrice.toFixed(2)])).toEqual([
      ["SKU-BIS-001", 24, "10.00"],
      ["SKU-TEA-003", 10, "145.00"],
    ]);
  });

  test("allows an order that uses the remaining credit exactly", async () => {
    await checkInAt(BANSAL); // 1,000.00 of credit left
    const response = await placeOrder(BANSAL, [{ sku_code: "SKU-BIS-001", qty: 100 }]); // 1,000.00

    expect(response.status).toBe(201);
    expect((await snapshotDatabase()).dues[BANSAL.id]).toBe("25000.00");
  });
});

describe("POST /api/v1/orders: rejections leave the database unchanged", () => {
  // Each case: [description, outlet, items, expected status, expected details (partial)]
  test.each([
    ["insufficient stock", GUPTA, [{ sku_code: "SKU-OIL-005", qty: 51 }], 422,
      { insufficient_stock: [{ sku_code: "SKU-OIL-005", requested: 51, available: 50 }] }],
    ["exceeded credit limit", BANSAL, [{ sku_code: "SKU-TEA-003", qty: 10 }], 422,
      { credit_limit: 25000, current_due: 24000, order_total: 1450, available_credit: 1000 }],
    ["unknown SKU", GUPTA, [{ sku_code: "SKU-BIS-001", qty: 1 }, { sku_code: "SKU-NOPE", qty: 1 }], 422,
      { unknown_skus: ["SKU-NOPE"] }],
    // One valid line + one short line: the valid line must NOT be deducted either.
    ["a valid line mixed with a short line", GUPTA,
      [{ sku_code: "SKU-BIS-001", qty: 24 }, { sku_code: "SKU-OIL-005", qty: 60 }], 422,
      { insufficient_stock: [{ sku_code: "SKU-OIL-005", requested: 60, available: 50 }] }],
  ])("%s", async (_label, outlet, items, expectedStatus, expectedDetails) => {
    await checkInAt(outlet);
    const before = await snapshotDatabase();

    const response = await placeOrder(outlet, items);

    expect(response.status).toBe(expectedStatus);
    expect(response.body.error.details).toEqual(expectedDetails);
    expect(await snapshotDatabase()).toEqual(before);
  });

  test("no check-in today", async () => {
    const before = await snapshotDatabase();
    const response = await placeOrder(GUPTA, [{ sku_code: "SKU-BIS-001", qty: 24 }]);

    expect(response.status).toBe(422);
    expect(response.body.error.message).toMatch(/no check-in at Gupta General Store today/);
    expect(await snapshotDatabase()).toEqual(before);
  });

  test("invalid body (400)", async () => {
    await checkInAt(GUPTA);
    const before = await snapshotDatabase();

    const response = await placeOrder(GUPTA, [{ sku_code: "SKU-BIS-001", qty: 0 }]);

    expect(response.status).toBe(400);
    expect(await snapshotDatabase()).toEqual(before);
  });
});

describe("POST /api/v1/orders: concurrency and atomicity", () => {
  test("two simultaneous orders cannot oversell stock", async () => {
    await checkInAt(GUPTA);
    const oil = [{ sku_code: "SKU-OIL-005", qty: 30 }]; // 50 in stock: only one can succeed

    const responses = await Promise.all([placeOrder(GUPTA, oil), placeOrder(GUPTA, oil)]);

    expect(responses.map((r) => r.status).sort()).toEqual([201, 422]);
    const after = await snapshotDatabase();
    expect(after.stock["SKU-OIL-005"]).toBe(20);
    expect(after.orders).toBe(1);
  });

  test("two simultaneous orders cannot exceed the credit limit", async () => {
    await checkInAt(BANSAL);
    const order600 = [{ sku_code: "SKU-BIS-001", qty: 60 }]; // 600.00 each; 1,000.00 credit left

    const responses = await Promise.all([placeOrder(BANSAL, order600), placeOrder(BANSAL, order600)]);

    expect(responses.map((r) => r.status).sort()).toEqual([201, 422]);
    const after = await snapshotDatabase();
    expect(after.dues[BANSAL.id]).toBe("24600.00");
    expect(after.stock["SKU-BIS-001"]).toBe(1200 - 60);
    expect(after.orders).toBe(1);
  });

  test("a failure AFTER stock was deducted rolls the deduction back", async () => {
    // Real service, real repositories, real PostgreSQL transaction. Only the
    // final credit write is rigged to fail, as if a concurrent order had won,
    // so the failure happens after the stock UPDATE already ran inside the transaction.
    await checkInAt(GUPTA);
    let stockInsideTransaction;

    const service = new OrderService({
      salesRepRepository: new SalesRepRepository(prisma),
      outletRepository: new OutletRepository(prisma),
      visitRepository: new VisitRepository(prisma),
      utcOffsetMinutes: 330,
      runInTransaction: (work) =>
        prisma.$transaction(async (tx) => {
          const realOutletRepository = new OutletRepository(tx);
          const result = await work({
            productRepository: new ProductRepository(tx),
            orderRepository: new OrderRepository(tx),
            outletRepository: {
              findCreditStatus: (id) => realOutletRepository.findCreditStatus(id),
              increaseDueIfWithinLimit: async () => {
                const product = await tx.product.findUnique({ where: { skuCode: "SKU-BIS-001" } });
                stockInsideTransaction = product.stockQty;
                return null; // simulate "limit reached by a concurrent order"
              },
            },
          });
          return result;
        }),
    });

    const before = await snapshotDatabase();
    await expect(
      service.createOrder({ salesRepId: rahul.id, outletId: GUPTA.id, items: [{ skuCode: "SKU-BIS-001", qty: 100 }] })
    ).rejects.toThrow(/exceeds available credit/);

    expect(stockInsideTransaction).toBe(1100); // the deduction really happened inside the transaction...
    expect(await snapshotDatabase()).toEqual(before); // ...and was undone by the rollback
  });
});
