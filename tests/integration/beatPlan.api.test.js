// GET /api/v1/reps/:repId/beat-plan, through Express, against the test database.
const request = require("supertest");
const app = require("../../src/app");
const { prisma, resetDatabase, findRepByPhone } = require("../helpers/db");
const { RAHUL_PHONE, PRIYA_PHONE, GUPTA, AGGARWAL, BANSAL, MONDAY, THURSDAY, SATURDAY } = require("../helpers/fixtures");

let rahul;
let priya;

beforeEach(async () => {
  await resetDatabase();
  rahul = await findRepByPhone(RAHUL_PHONE);
  priya = await findRepByPhone(PRIYA_PHONE);
});

afterAll(() => prisma.$disconnect());

const getBeatPlan = (repId, query) => request(app).get(`/api/v1/reps/${repId}/beat-plan`).query(query);
const outletNames = (response) => response.body.outlets.map((outlet) => outlet.name);

describe("GET /api/v1/reps/:repId/beat-plan", () => {
  test("returns the rep's beat for the weekday of the date", async () => {
    const response = await getBeatPlan(rahul.id, { date: MONDAY });

    expect(response.status).toBe(200);
    expect(response.body.day_of_week).toBe("MONDAY");
    expect(response.body.beat.name).toBe("Karol Bagh Market Beat");
    expect(response.body.outlets).toHaveLength(3);
  });

  test("sorts outlets from nearest to farthest from the starting point", async () => {
    // Start right next to Bansal Provision Store.
    const response = await getBeatPlan(rahul.id, { date: MONDAY, lat: 28.6495, lng: 77.1935 });

    expect(outletNames(response)).toEqual([BANSAL.name, GUPTA.name, AGGARWAL.name]);
    const distances = response.body.outlets.map((outlet) => outlet.distance_meters);
    expect(distances).toEqual([...distances].sort((a, b) => a - b));
  });

  test("a different starting point gives a different order", async () => {
    // Start exactly at Aggarwal Kirana Bhandar.
    const response = await getBeatPlan(rahul.id, { date: MONDAY, lat: AGGARWAL.lat, lng: AGGARWAL.lng });

    expect(outletNames(response)).toEqual([AGGARWAL.name, GUPTA.name, BANSAL.name]);
    expect(response.body.outlets[0].distance_meters).toBe(0);
  });

  test("without coordinates, sorts by name and leaves distance empty", async () => {
    const response = await getBeatPlan(rahul.id, { date: MONDAY });

    expect(outletNames(response)).toEqual([AGGARWAL.name, BANSAL.name, GUPTA.name]);
    response.body.outlets.forEach((outlet) => expect(outlet.distance_meters).toBeNull());
  });

  test("includes coordinates, credit limit, current due and visited_today", async () => {
    const response = await getBeatPlan(rahul.id, { date: MONDAY });
    const bansal = response.body.outlets.find((outlet) => outlet.id === BANSAL.id);

    expect(bansal).toEqual({
      id: BANSAL.id,
      name: BANSAL.name,
      lat: BANSAL.lat,
      lng: BANSAL.lng,
      credit_limit: 25000,
      current_due: 24000,
      visited_today: false,
      distance_meters: null,
    });
  });

  test("visited_today counts only visits on that date in IST", async () => {
    const visitAt = (outlet, checkedInAt) =>
      prisma.visit.create({
        data: { salesRepId: rahul.id, outletId: outlet.id, lat: outlet.lat, lng: outlet.lng, distanceMeters: 0, checkedInAt },
      });
    await visitAt(AGGARWAL, new Date("2026-12-14T03:30:00Z")); // Monday 09:00 IST -> counts
    await visitAt(GUPTA, new Date("2026-12-13T18:00:00Z")); // Sunday 23:30 IST -> does not count

    const response = await getBeatPlan(rahul.id, { date: MONDAY });
    const visited = Object.fromEntries(response.body.outlets.map((o) => [o.id, o.visited_today]));

    expect(visited).toEqual({ [AGGARWAL.id]: true, [GUPTA.id]: false, [BANSAL.id]: false });
  });

  test("each rep gets their own beat", async () => {
    const response = await getBeatPlan(priya.id, { date: THURSDAY });

    expect(response.body.beat.name).toBe("Rajouri Garden Beat");
    expect(response.body.outlets).toHaveLength(2);
  });

  test("returns an empty beat payload when nothing is scheduled", async () => {
    const response = await getBeatPlan(rahul.id, { date: SATURDAY });

    expect(response.status).toBe(200);
    expect(response.body.beat).toBeNull();
    expect(response.body.outlets).toEqual([]);
  });

  test("returns 404 for an unknown rep", async () => {
    const response = await getBeatPlan("no-such-rep", { date: MONDAY });
    expect(response.status).toBe(404);
  });

  test("returns 400 when date is missing or invalid", async () => {
    expect((await getBeatPlan(rahul.id, {})).status).toBe(400);
    expect((await getBeatPlan(rahul.id, { date: "2026-02-30" })).status).toBe(400);
  });
});
