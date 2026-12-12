// Named references to seeded data, so tests read like the business story.
const { OUTLETS, SALES_REPS } = require("../../prisma/seed");

const outletById = Object.fromEntries(OUTLETS.map((outlet) => [outlet.id, outlet]));
const repByKey = Object.fromEntries(SALES_REPS.map((rep) => [rep.key, rep]));

module.exports = {
  RAHUL_PHONE: repByKey.rahul.phone, // Monday beat: Karol Bagh
  PRIYA_PHONE: repByKey.priya.phone, // Thursday beat: Rajouri Garden

  GUPTA: outletById["seed-outlet-01"], // credit 50,000, due 12,500
  AGGARWAL: outletById["seed-outlet-02"],
  BANSAL: outletById["seed-outlet-03"], // credit 25,000, due 24,000 -> only 1,000 left

  MONDAY: "2026-12-14",
  THURSDAY: "2026-12-17",
  SATURDAY: "2026-12-12",
};
