// Shared helpers for integration tests. Uses the app's own PrismaClient,
// which integration.env.js has already pointed at the test database.
const prisma = require("../../src/config/prisma");
const { seedDatabase } = require("../../prisma/seed");

/** Known starting state: no orders or visits, seed values for everything else. */
async function resetDatabase() {
  // Children before parents because of foreign keys (OrderItem -> Order).
  await prisma.orderItem.deleteMany();
  await prisma.order.deleteMany();
  await prisma.visit.deleteMany();
  await seedDatabase(prisma); // upserts: also resets stock and outlet dues
}

/** Everything an order can change, for "nothing changed" assertions. */
async function snapshotDatabase() {
  const [products, outlets, orders, orderItems, visits] = await Promise.all([
    prisma.product.findMany({ orderBy: { skuCode: "asc" }, select: { skuCode: true, stockQty: true } }),
    prisma.outlet.findMany({ orderBy: { id: "asc" }, select: { id: true, currentDue: true } }),
    prisma.order.count(),
    prisma.orderItem.count(),
    prisma.visit.count(),
  ]);
  return {
    stock: Object.fromEntries(products.map((p) => [p.skuCode, p.stockQty])),
    dues: Object.fromEntries(outlets.map((o) => [o.id, o.currentDue.toFixed(2)])),
    orders,
    orderItems,
    visits,
  };
}

function findRepByPhone(phone) {
  return prisma.salesRep.findUniqueOrThrow({ where: { phone } });
}

module.exports = { prisma, resetDatabase, snapshotDatabase, findRepByPhone };
