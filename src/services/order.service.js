// Business logic for API 3: Capture Secondary Order.
//
// All writes (stock, outlet due, order + items) happen inside ONE database
// transaction: if any step throws, PostgreSQL rolls back every write made so far.
const { Prisma } = require("@prisma/client");
const { NotFoundError, BusinessRuleError } = require("../utils/errors");
const { getDayRangeUtc, toLocalDateString } = require("../utils/date");

// Exact decimal arithmetic for money (never JavaScript floats).
const { Decimal } = Prisma;

class OrderService {
  /**
   * @param {object} deps
   * @param {Function} deps.runInTransaction (work) => Promise. Calls work() with
   *   repositories bound to one transaction; see container.js.
   * @param {Function} [deps.now] returns the current time; replaceable in tests.
   */
  constructor({ salesRepRepository, outletRepository, visitRepository, runInTransaction, utcOffsetMinutes, now }) {
    this.salesRepRepository = salesRepRepository;
    this.outletRepository = outletRepository;
    this.visitRepository = visitRepository;
    this.runInTransaction = runInTransaction;
    this.utcOffsetMinutes = utcOffsetMinutes;
    this.now = now || (() => new Date());
  }

  /**
   * @param {{ salesRepId: string, outletId: string, items: { skuCode: string, qty: number }[] }} input
   *   already validated by the controller layer
   */
  async createOrder({ salesRepId, outletId, items }) {
    // ---- Checks that need no locks: done BEFORE the transaction, keeping it short ----

    const [salesRep, outlet] = await Promise.all([
      this.salesRepRepository.findById(salesRepId),
      this.outletRepository.findById(outletId),
    ]);
    if (!salesRep) throw new NotFoundError(`Sales representative ${salesRepId} not found`);
    if (!outlet) throw new NotFoundError(`Outlet ${outletId} not found`);

    // Rule 1: the rep must have checked into this outlet today (business timezone).
    const today = toLocalDateString(this.now(), this.utcOffsetMinutes);
    const checkedInToday = await this.visitRepository.existsInRange(
      salesRepId,
      outletId,
      getDayRangeUtc(today, this.utcOffsetMinutes)
    );
    if (!checkedInToday) {
      throw new BusinessRuleError(
        `Order rejected: no check-in at ${outlet.name} today (${today}). Check in at the outlet first.`
      );
    }

    // ---- Everything else is all-or-nothing ----
    return this.runInTransaction(async ({ productRepository, outletRepository, orderRepository }) => {
      // Rule 2: every SKU must exist for the rep's distributor (one batch query).
      const products = await productRepository.findBySkuCodes(
        salesRep.distributorId,
        items.map((item) => item.skuCode)
      );
      const productBySku = new Map(products.map((product) => [product.skuCode, product]));

      const unknownSkus = items.filter((item) => !productBySku.has(item.skuCode)).map((item) => item.skuCode);
      if (unknownSkus.length > 0) {
        throw new BusinessRuleError(`Order rejected: unknown SKU code(s): ${unknownSkus.join(", ")}`, {
          unknown_skus: unknownSkus,
        });
      }

      // Rule 3: enough stock for every line (report ALL shortages at once).
      const shortages = items
        .map((item) => ({ item, product: productBySku.get(item.skuCode) }))
        .filter(({ item, product }) => item.qty > product.stockQty)
        .map(({ item, product }) => toShortage(item.skuCode, item.qty, product.stockQty));
      if (shortages.length > 0) {
        throw insufficientStockError(shortages);
      }

      // Rule 4: order total, with exact decimal arithmetic.
      const lines = items.map((item) => {
        const product = productBySku.get(item.skuCode);
        return {
          productId: product.id,
          skuCode: product.skuCode,
          name: product.name,
          qty: item.qty,
          unitPrice: product.unitPrice,
          lineTotal: product.unitPrice.mul(item.qty),
        };
      });
      const totalAmount = lines.reduce((sum, line) => sum.add(line.lineTotal), new Decimal(0));

      // Rule 5: current due + order total must not exceed the credit limit.
      const credit = await outletRepository.findCreditStatus(outletId);
      if (credit.currentDue.add(totalAmount).gt(credit.creditLimit)) {
        throw creditLimitError(credit, totalAmount);
      }

      // ---- Writes. Each is GUARDED: it re-checks its rule atomically in the
      // database, so a concurrent order that slipped in after our reads above
      // cannot cause negative stock or an exceeded credit limit. ----

      // Rule 7: deduct stock. Sorted by product id so concurrent orders always
      // lock product rows in the same order, which prevents deadlocks.
      const linesInLockOrder = [...lines].sort((a, b) => a.productId.localeCompare(b.productId));
      for (const line of linesInLockOrder) {
        const reduced = await productRepository.decrementStockIfAvailable(line.productId, line.qty);
        if (!reduced) {
          // Another order took the stock between our read and this write.
          throw insufficientStockError([toShortage(line.skuCode, line.qty, null)]);
        }
      }

      // Rule 8: increase the outlet's due, only if still within the limit.
      const updatedCredit = await outletRepository.increaseDueIfWithinLimit(outletId, totalAmount.toFixed(2));
      if (!updatedCredit) {
        const latestCredit = await outletRepository.findCreditStatus(outletId);
        throw creditLimitError(latestCredit, totalAmount);
      }

      // Rule 6: create the order and its items (one nested write).
      const order = await orderRepository.createWithItems({ salesRepId, outletId, totalAmount, items: lines });

      return { order, lines, outlet: { id: outlet.id, name: outlet.name, ...updatedCredit } };
    });
  }
}

function toShortage(skuCode, requested, available) {
  return { sku_code: skuCode, requested, available };
}

function insufficientStockError(shortages) {
  const skuList = shortages.map((shortage) => shortage.sku_code).join(", ");
  return new BusinessRuleError(`Order rejected: insufficient stock for ${skuList}`, {
    insufficient_stock: shortages,
  });
}

function creditLimitError({ creditLimit, currentDue }, orderTotal) {
  const availableCredit = Decimal.max(creditLimit.sub(currentDue), 0);
  return new BusinessRuleError(
    `Order rejected: order total ${orderTotal.toFixed(2)} exceeds available credit ${availableCredit.toFixed(2)}`,
    {
      credit_limit: creditLimit.toNumber(),
      current_due: currentDue.toNumber(),
      order_total: orderTotal.toNumber(),
      available_credit: availableCredit.toNumber(),
    }
  );
}

module.exports = OrderService;
