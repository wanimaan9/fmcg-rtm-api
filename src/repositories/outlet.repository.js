// Data access for Outlet.

class OutletRepository {
  // `prisma` may be the normal client OR a transaction client (tx).
  constructor(prisma) {
    this.prisma = prisma;
  }

  /** The outlet's registered location, or null if the outlet does not exist. */
  findById(id) {
    return this.prisma.outlet.findUnique({
      where: { id },
      select: { id: true, name: true, lat: true, lng: true },
    });
  }

  /** Current credit position: { creditLimit, currentDue } as Decimals, or null. */
  findCreditStatus(id) {
    return this.prisma.outlet.findUnique({
      where: { id },
      select: { creditLimit: true, currentDue: true },
    });
  }

  /**
   * Guarded write: add `amount` to the outlet's due ONLY if the result stays
   * within the credit limit, as one atomic statement.
   *
   * Raw SQL because Prisma's query API cannot express a condition that does
   * arithmetic across two columns ("currentDue" + amount <= "creditLimit").
   * The ${...} values are sent as bound parameters, never pasted into the SQL
   * text, so this is safe from SQL injection.
   *
   * @param {string} amount decimal string, e.g. "1250.00"
   * @returns the updated { creditLimit, currentDue }, or null if the limit would be exceeded
   */
  async increaseDueIfWithinLimit(id, amount) {
    const rows = await this.prisma.$queryRaw`
      UPDATE "Outlet"
      SET "currentDue" = "currentDue" + CAST(${amount} AS DECIMAL(12, 2))
      WHERE "id" = ${id}
        AND "currentDue" + CAST(${amount} AS DECIMAL(12, 2)) <= "creditLimit"
      RETURNING "creditLimit", "currentDue"`;
    return rows[0] || null;
  }
}

module.exports = OutletRepository;
