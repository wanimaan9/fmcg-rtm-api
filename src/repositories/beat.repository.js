// Data access for Beat.

class BeatRepository {
  constructor(prisma) {
    this.prisma = prisma;
  }

  /**
   * The rep's beat for a weekday, with its outlets, in ONE query.
   * Uses the @@unique([salesRepId, dayOfWeek]) key, so there is at most one.
   * Returns null if nothing is scheduled.
   */
  findByRepAndDayWithOutlets(salesRepId, dayOfWeek) {
    return this.prisma.beat.findUnique({
      where: { salesRepId_dayOfWeek: { salesRepId, dayOfWeek } },
      include: {
        outlets: {
          select: {
            id: true,
            name: true,
            lat: true,
            lng: true,
            creditLimit: true,
            currentDue: true,
          },
        },
      },
    });
  }
}

module.exports = BeatRepository;
