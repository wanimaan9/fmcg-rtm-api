// Data access for Outlet.

class OutletRepository {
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
}

module.exports = OutletRepository;
