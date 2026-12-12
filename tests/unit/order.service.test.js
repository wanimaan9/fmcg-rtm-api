// Tests the order business rules WITHOUT a database: repositories and the
// transaction runner are fakes passed in through the constructor.
// (Real rollback behaviour in PostgreSQL is verified against the database.)
const { Prisma } = require("@prisma/client");
const OrderService = require("../../src/services/order.service");
const { NotFoundError, BusinessRuleError } = require("../../src/utils/errors");

const { Decimal } = Prisma;
const IST = 330;
// 10:00 IST on 14 Dec 2026, a fixed "now" so tests never depend on the real clock.
const NOW = new Date("2026-12-14T04:30:00Z");

const REP = { id: "rep-1", distributorId: "dist-1" };
const OUTLET = { id: "outlet-1", name: "Gupta General Store" };
const PRODUCTS = [
  { id: "p-biscuit", skuCode: "SKU-BIS-001", name: "Glucose Biscuits", unitPrice: new Decimal("10.00"), stockQty: 1200 },
  { id: "p-tea", skuCode: "SKU-TEA-003", name: "Assam Tea", unitPrice: new Decimal("145.00"), stockQty: 300 },
  { id: "p-oil", skuCode: "SKU-OIL-005", name: "Mustard Oil", unitPrice: new Decimal("185.00"), stockQty: 50 },
];

function buildService({
  checkedIn = true,
  credit = { creditLimit: new Decimal("50000.00"), currentDue: new Decimal("12500.00") },
  stockWriteSucceeds = true,
  dueWriteSucceeds = true,
} = {}) {
  const fakes = {
    productRepository: {
      findBySkuCodes: jest.fn(async (_distributorId, skuCodes) => PRODUCTS.filter((p) => skuCodes.includes(p.skuCode))),
      decrementStockIfAvailable: jest.fn(async () => stockWriteSucceeds),
    },
    outletRepository: {
      findCreditStatus: jest.fn(async () => credit),
      increaseDueIfWithinLimit: jest.fn(async (_id, amount) =>
        dueWriteSucceeds ? { creditLimit: credit.creditLimit, currentDue: credit.currentDue.add(amount) } : null
      ),
    },
    orderRepository: {
      createWithItems: jest.fn(async (data) => ({ id: "order-1", status: "CONFIRMED", createdAt: NOW, ...data })),
    },
  };

  const visitRepository = { existsInRange: jest.fn(async () => checkedIn) };
  const service = new OrderService({
    salesRepRepository: { findById: async (id) => (id === REP.id ? REP : null) },
    outletRepository: { findById: async (id) => (id === OUTLET.id ? OUTLET : null) },
    visitRepository,
    // Fake transaction: just runs the work with the fake repositories.
    runInTransaction: jest.fn((work) => work(fakes)),
    utcOffsetMinutes: IST,
    now: () => NOW,
  });
  return { service, fakes, visitRepository };
}

const order = (items) => ({ salesRepId: REP.id, outletId: OUTLET.id, items });

describe("OrderService.createOrder", () => {
  test("creates an order with an exact decimal total", async () => {
    const { service, fakes } = buildService();
    const result = await service.createOrder(
      order([
        { skuCode: "SKU-BIS-001", qty: 24 }, // 24 * 10.00  =  240.00
        { skuCode: "SKU-TEA-003", qty: 10 }, // 10 * 145.00 = 1450.00
      ])
    );

    expect(result.order.totalAmount.toFixed(2)).toBe("1690.00");
    expect(result.outlet.currentDue.toFixed(2)).toBe("14190.00"); // 12500 + 1690
    expect(fakes.orderRepository.createWithItems).toHaveBeenCalledTimes(1);
  });

  test("deducts stock for every line, in product-id order (deadlock prevention)", async () => {
    const { service, fakes } = buildService();
    await service.createOrder(
      order([
        { skuCode: "SKU-TEA-003", qty: 10 },
        { skuCode: "SKU-BIS-001", qty: 24 },
      ])
    );

    expect(fakes.productRepository.decrementStockIfAvailable.mock.calls).toEqual([
      ["p-biscuit", 24],
      ["p-tea", 10],
    ]);
  });

  test("looks up the check-in for today's IST date", async () => {
    const { service, visitRepository } = buildService();
    await service.createOrder(order([{ skuCode: "SKU-BIS-001", qty: 1 }]));

    const [, , range] = visitRepository.existsInRange.mock.calls[0];
    expect(range.start.toISOString()).toBe("2026-12-13T18:30:00.000Z");
    expect(range.end.toISOString()).toBe("2026-12-14T18:30:00.000Z");
  });

  test("rejects when the rep has not checked in today, before opening a transaction", async () => {
    const { service, fakes } = buildService({ checkedIn: false });
    const error = await service.createOrder(order([{ skuCode: "SKU-BIS-001", qty: 1 }])).catch((e) => e);

    expect(error).toBeInstanceOf(BusinessRuleError);
    expect(error.message).toMatch(/no check-in at Gupta General Store today \(2026-12-14\)/);
    expect(fakes.productRepository.findBySkuCodes).not.toHaveBeenCalled();
  });

  test.each([
    ["rep", { salesRepId: "nope", outletId: OUTLET.id }],
    ["outlet", { salesRepId: REP.id, outletId: "nope" }],
  ])("returns 404 for an unknown %s", async (_label, ids) => {
    const { service } = buildService();
    await expect(service.createOrder({ ...ids, items: [{ skuCode: "SKU-BIS-001", qty: 1 }] })).rejects.toBeInstanceOf(
      NotFoundError
    );
  });

  test("lists every unknown SKU and writes nothing", async () => {
    const { service, fakes } = buildService();
    const error = await service
      .createOrder(
        order([
          { skuCode: "SKU-BIS-001", qty: 1 },
          { skuCode: "SKU-FAKE-1", qty: 1 },
          { skuCode: "SKU-FAKE-2", qty: 1 },
        ])
      )
      .catch((e) => e);

    expect(error.statusCode).toBe(422);
    expect(error.details).toEqual({ unknown_skus: ["SKU-FAKE-1", "SKU-FAKE-2"] });
    expect(fakes.productRepository.decrementStockIfAvailable).not.toHaveBeenCalled();
    expect(fakes.orderRepository.createWithItems).not.toHaveBeenCalled();
  });

  test("lists every stock shortage and writes nothing", async () => {
    const { service, fakes } = buildService();
    const error = await service
      .createOrder(
        order([
          { skuCode: "SKU-OIL-005", qty: 51 },
          { skuCode: "SKU-TEA-003", qty: 301 },
        ])
      )
      .catch((e) => e);

    expect(error.details).toEqual({
      insufficient_stock: [
        { sku_code: "SKU-OIL-005", requested: 51, available: 50 },
        { sku_code: "SKU-TEA-003", requested: 301, available: 300 },
      ],
    });
    expect(fakes.productRepository.decrementStockIfAvailable).not.toHaveBeenCalled();
  });

  test("allows an order that uses the credit limit exactly", async () => {
    // Available credit 1,000.00; order 100 * 10.00 = 1,000.00.
    const { service } = buildService({
      credit: { creditLimit: new Decimal("25000.00"), currentDue: new Decimal("24000.00") },
    });
    const result = await service.createOrder(order([{ skuCode: "SKU-BIS-001", qty: 100 }]));
    expect(result.outlet.currentDue.toFixed(2)).toBe("25000.00");
  });

  test("rejects an order 0.01 over the credit limit and writes nothing", async () => {
    const { service, fakes } = buildService({
      credit: { creditLimit: new Decimal("25000.00"), currentDue: new Decimal("24000.01") },
    });
    const error = await service.createOrder(order([{ skuCode: "SKU-BIS-001", qty: 100 }])).catch((e) => e);

    expect(error.details).toEqual({
      credit_limit: 25000,
      current_due: 24000.01,
      order_total: 1000,
      available_credit: 999.99,
    });
    expect(fakes.productRepository.decrementStockIfAvailable).not.toHaveBeenCalled();
  });

  test("fails (so the transaction rolls back) if stock was taken by a concurrent order", async () => {
    const { service, fakes } = buildService({ stockWriteSucceeds: false });
    const error = await service.createOrder(order([{ skuCode: "SKU-OIL-005", qty: 30 }])).catch((e) => e);

    expect(error).toBeInstanceOf(BusinessRuleError);
    expect(error.message).toMatch(/insufficient stock for SKU-OIL-005/);
    expect(fakes.orderRepository.createWithItems).not.toHaveBeenCalled();
  });

  test("fails (so the transaction rolls back) if credit was used up by a concurrent order", async () => {
    const { service, fakes } = buildService({ dueWriteSucceeds: false });
    const error = await service.createOrder(order([{ skuCode: "SKU-BIS-001", qty: 1 }])).catch((e) => e);

    expect(error.message).toMatch(/exceeds available credit/);
    expect(fakes.orderRepository.createWithItems).not.toHaveBeenCalled();
  });
});
