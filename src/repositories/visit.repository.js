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

  /** True if the rep checked into this outlet at least once within [start, end). */
  async existsInRange(salesRepId, outletId, { start, end }) {
    const visit = await this.prisma.visit.findFirst({
      where: { salesRepId, outletId, checkedInAt: { gte: start, lt: end } },
      select: { id: true },
    });
    return visit !== null;
  }

  /**
   * Saves a check-in. checkedInAt is left out so PostgreSQL fills it with
   * now() (@default(now()) in the schema): the server's clock decides the
   * time, not the phone's, which the rep could change.
   */
  create({ salesRepId, outletId, lat, lng, distanceMeters }) {
    return this.prisma.visit.create({
      data: { salesRepId, outletId, lat, lng, distanceMeters },
    });
  }
}

module.exports = VisitRepository;
