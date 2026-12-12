// Data access for Order and OrderItem.

class OrderRepository {
  // Used inside the order transaction, so `prisma` is normally a transaction client (tx).
  constructor(prisma) {
    this.prisma = prisma;
  }

  /**
   * Creates the order and all its items in ONE nested write: Prisma inserts
   * the Order, then the OrderItems with orderId filled in automatically.
   */
  createWithItems({ salesRepId, outletId, totalAmount, items }) {
    return this.prisma.order.create({
      data: {
        salesRepId,
        outletId,
        totalAmount,
        status: "CONFIRMED",
        items: {
          create: items.map((item) => ({
            productId: item.productId,
            skuCode: item.skuCode,
            qty: item.qty,
            unitPrice: item.unitPrice, // price snapshot at the time of the order
          })),
        },
      },
      include: { items: true },
    });
  }
}

module.exports = OrderRepository;
