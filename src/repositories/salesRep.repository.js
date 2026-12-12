// Data access for SalesRep. The only layer that talks to Prisma about reps.

class SalesRepRepository {
  // The Prisma client is passed in rather than imported, so the same class can
  // later run inside a transaction (by passing the transaction client) or
  // against a test database.
  constructor(prisma) {
    this.prisma = prisma;
  }

  findById(id) {
    return this.prisma.salesRep.findUnique({ where: { id } });
  }
}

module.exports = SalesRepRepository;
