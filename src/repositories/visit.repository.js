// Data access for Visit.

class VisitRepository {
  constructor(prisma) {
    this.prisma = prisma;
  }

  /**
   * Which of the given outlets this rep checked into within [start, end).
   * One query for all outlets (WHERE outletId IN (...)) instead of one query
   * per outlet, which would be the N+1 problem.
   * Matches the Visit(salesRepId, outletId, checkedInAt) index.
   *
   * @returns {Promise<Set<string>>} ids of visited outlets
   */
  async findVisitedOutletIds(salesRepId, outletIds, { start, end }) {
    if (outletIds.length === 0) return new Set();

    const visits = await this.prisma.visit.findMany({
      where: {
        salesRepId,
        outletId: { in: outletIds },
        checkedInAt: { gte: start, lt: end },
      },
      select: { outletId: true },
      distinct: ["outletId"],
    });

    return new Set(visits.map((visit) => visit.outletId));
  }
}

module.exports = VisitRepository;
