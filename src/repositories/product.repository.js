// Data access for Product.

class ProductRepository {
  // `prisma` may be the normal client OR a transaction client (tx): the
  // queries are identical, only the connection they run on differs.
  constructor(prisma) {
    this.prisma = prisma;
  }

  /**
   * All requested SKUs of one distributor in ONE query (WHERE skuCode IN (...)),
   * never one query per SKU (N+1). Missing SKUs are simply absent from the result.
   */
  findBySkuCodes(distributorId, skuCodes) {
    return this.prisma.product.findMany({
      where: { distributorId, skuCode: { in: skuCodes } },
      select: { id: true, skuCode: true, name: true, unitPrice: true, stockQty: true },
    });
  }

  /**
   * The products a distributor sells, as the order note parser needs them:
   * only SKU code and name (no prices or stock, which the parser has no use for).
   */
  findCatalogByDistributor(distributorId) {
    return this.prisma.product.findMany({
      where: { distributorId },
      select: { skuCode: true, name: true },
      orderBy: { skuCode: "asc" },
    });
  }

  /**
   * Guarded write: reduce stock ONLY if enough is left, as one atomic statement:
   *   UPDATE "Product" SET "stockQty" = "stockQty" - qty
   *   WHERE id = ? AND "stockQty" >= qty
   * PostgreSQL locks the row while updating, so two concurrent orders cannot
   * both take the last units. Returns true if the stock was reduced.
   */
  async decrementStockIfAvailable(productId, qty) {
    const { count } = await this.prisma.product.updateMany({
      where: { id: productId, stockQty: { gte: qty } },
      data: { stockQty: { decrement: qty } },
    });
    return count === 1;
  }
}

module.exports = ProductRepository;
