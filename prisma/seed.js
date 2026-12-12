// Seeds the database with realistic sample data for a Delhi FMCG distributor.
//
// Idempotent: every record is written with upsert() on a stable unique key,
// so running this script any number of times leaves exactly the same data.
// Re-running also RESETS stock and outlet dues to the values below, which
// gives us a known starting state for manual and automated testing.
//
// Run with: npx prisma db seed   (or: npm run db:seed)
// Tests import seedDatabase() from this file to reset the test database.

// ---------------------------------------------------------------------------
// Sample data
// Fixed ids are used for Distributor and Outlet because those models have no
// other unique field to upsert on. Money values are strings so they map
// exactly onto PostgreSQL DECIMAL(12,2) without floating-point rounding.
// ---------------------------------------------------------------------------

const DISTRIBUTOR = {
  id: "seed-distributor-delhi-01",
  name: "Yamuna Trading Company",
  regionCode: "DL-WEST",
};

const SALES_REPS = [
  { key: "rahul", name: "Rahul Verma", phone: "+919800000001" },
  { key: "priya", name: "Priya Sharma", phone: "+919800000002" },
];

// Each rep has one beat, on a different weekday.
const BEATS = [
  { key: "karolBagh", repKey: "rahul", name: "Karol Bagh Market Beat", dayOfWeek: "MONDAY" },
  { key: "rajouriGarden", repKey: "priya", name: "Rajouri Garden Beat", dayOfWeek: "THURSDAY" },
];

// Coordinates are real points in each neighbourhood, a few hundred metres
// apart, which is what a walking beat looks like.
const OUTLETS = [
  {
    id: "seed-outlet-01",
    beatKey: "karolBagh",
    name: "Gupta General Store",
    lat: 28.6517,
    lng: 77.1903,
    creditLimit: "50000.00",
    currentDue: "12500.00",
  },
  {
    id: "seed-outlet-02",
    beatKey: "karolBagh",
    name: "Aggarwal Kirana Bhandar",
    lat: 28.6538,
    lng: 77.1885,
    creditLimit: "30000.00",
    currentDue: "8000.00",
  },
  {
    // Almost at its credit limit: useful for testing credit rejection.
    id: "seed-outlet-03",
    beatKey: "karolBagh",
    name: "Bansal Provision Store",
    lat: 28.6496,
    lng: 77.1932,
    creditLimit: "25000.00",
    currentDue: "24000.00",
  },
  {
    id: "seed-outlet-04",
    beatKey: "rajouriGarden",
    name: "Malhotra Super Mart",
    lat: 28.6412,
    lng: 77.1215,
    creditLimit: "75000.00",
    currentDue: "0.00",
  },
  {
    id: "seed-outlet-05",
    beatKey: "rajouriGarden",
    name: "Kapoor Daily Needs",
    lat: 28.6439,
    lng: 77.1189,
    creditLimit: "40000.00",
    currentDue: "15500.00",
  },
];

const PRODUCTS = [
  { skuCode: "SKU-BIS-001", name: "Glucose Biscuits 100g", unitPrice: "10.00", stockQty: 1200 },
  { skuCode: "SKU-NDL-002", name: "Instant Masala Noodles 70g", unitPrice: "14.00", stockQty: 800 },
  { skuCode: "SKU-TEA-003", name: "Assam CTC Tea 250g", unitPrice: "145.00", stockQty: 300 },
  { skuCode: "SKU-DET-004", name: "Detergent Powder 1kg", unitPrice: "99.00", stockQty: 400 },
  // Low stock: useful for testing insufficient-stock rejection.
  { skuCode: "SKU-OIL-005", name: "Kachi Ghani Mustard Oil 1L", unitPrice: "185.00", stockQty: 50 },
];

// ---------------------------------------------------------------------------
// Seeding steps, in parent -> child order so every foreign key already exists
// ---------------------------------------------------------------------------

// Each step receives the Prisma client as a parameter, so the same code can
// seed the development database (CLI) or the test database (Jest).

async function seedDistributor(prisma) {
  const { id, ...fields } = DISTRIBUTOR;
  return prisma.distributor.upsert({
    where: { id },
    update: fields,
    create: DISTRIBUTOR,
  });
}

// Returns a map like { rahul: <SalesRep>, priya: <SalesRep> }.
async function seedSalesReps(prisma, distributorId) {
  const repsByKey = {};
  for (const { key, ...rep } of SALES_REPS) {
    repsByKey[key] = await prisma.salesRep.upsert({
      where: { phone: rep.phone },
      update: { name: rep.name, distributorId },
      create: { ...rep, distributorId },
    });
  }
  return repsByKey;
}

// Returns a map like { karolBagh: <Beat>, rajouriGarden: <Beat> }.
async function seedBeats(prisma, repsByKey) {
  const beatsByKey = {};
  for (const { key, repKey, name, dayOfWeek } of BEATS) {
    const salesRepId = repsByKey[repKey].id;
    beatsByKey[key] = await prisma.beat.upsert({
      // Compound unique key generated from @@unique([salesRepId, dayOfWeek]).
      where: { salesRepId_dayOfWeek: { salesRepId, dayOfWeek } },
      update: { name },
      create: { name, dayOfWeek, salesRepId },
    });
  }
  return beatsByKey;
}

async function seedOutlets(prisma, beatsByKey) {
  for (const { beatKey, id, ...fields } of OUTLETS) {
    const data = { ...fields, beatId: beatsByKey[beatKey].id };
    await prisma.outlet.upsert({
      where: { id },
      update: data,
      create: { id, ...data },
    });
  }
}

async function seedProducts(prisma, distributorId) {
  for (const product of PRODUCTS) {
    const data = { ...product, distributorId };
    await prisma.product.upsert({
      where: { skuCode: product.skuCode },
      update: data,
      create: data,
    });
  }
}

/**
 * Upserts all sample data. Safe to run any number of times.
 * @param {import("@prisma/client").PrismaClient} prisma
 * @param {{ log?: (message: string) => void }} [options]
 */
async function seedDatabase(prisma, { log = () => {} } = {}) {
  const distributor = await seedDistributor(prisma);
  log(`  Distributor:   ${distributor.name}`);

  const repsByKey = await seedSalesReps(prisma, distributor.id);
  log(`  Sales reps:    ${Object.keys(repsByKey).length}`);

  const beatsByKey = await seedBeats(prisma, repsByKey);
  log(`  Beats:         ${Object.keys(beatsByKey).length}`);

  await seedOutlets(prisma, beatsByKey);
  log(`  Outlets:       ${OUTLETS.length}`);

  await seedProducts(prisma, distributor.id);
  log(`  Products:      ${PRODUCTS.length}`);
}

module.exports = { seedDatabase, DISTRIBUTOR, SALES_REPS, BEATS, OUTLETS, PRODUCTS };

// Run only when executed directly (`node prisma/seed.js`, which is what
// `prisma db seed` does), NOT when another file require()s this one.
if (require.main === module) {
  require("dotenv/config");
  const { PrismaClient } = require("@prisma/client");
  const prisma = new PrismaClient();

  console.log("Seeding database...");
  seedDatabase(prisma, { log: console.log })
    .then(() => console.log("Seeding finished."))
    .catch((error) => {
      console.error("Seeding failed:", error);
      process.exitCode = 1;
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
