// POST /api/v1/visits/check-in, through Express, against the test database.
const request = require("supertest");
const app = require("../../src/app");
const { prisma, resetDatabase, findRepByPhone } = require("../helpers/db");
const { RAHUL_PHONE, GUPTA, AGGARWAL } = require("../helpers/fixtures");

let rahul;

beforeEach(async () => {
  await resetDatabase();
  rahul = await findRepByPhone(RAHUL_PHONE);
});

afterAll(() => prisma.$disconnect());

const checkIn = (body) => request(app).post("/api/v1/visits/check-in").send(body);

describe("POST /api/v1/visits/check-in", () => {
  test("accepts a check-in at the outlet and saves the visit (201)", async () => {
    const response = await checkIn({ sales_rep_id: rahul.id, outlet_id: GUPTA.id, lat: GUPTA.lat, lng: GUPTA.lng });

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({ sales_rep_id: rahul.id, outlet_id: GUPTA.id, distance_meters: 0 });

    const saved = await prisma.visit.findUnique({ where: { id: response.body.id } });
    expect(saved).toMatchObject({ salesRepId: rahul.id, outletId: GUPTA.id, lat: GUPTA.lat, lng: GUPTA.lng });
  });

  test("accepts a check-in inside 500 m and stores the calculated distance", async () => {
    // Checking into Aggarwal while standing at Gupta: about 292 m away.
    const response = await checkIn({ sales_rep_id: rahul.id, outlet_id: AGGARWAL.id, lat: GUPTA.lat, lng: GUPTA.lng });

    expect(response.status).toBe(201);
    const saved = await prisma.visit.findUnique({ where: { id: response.body.id } });
    expect(saved.distanceMeters).toBeGreaterThan(290);
    expect(saved.distanceMeters).toBeLessThan(295);
  });

  test("rejects a check-in more than 500 m away (400) and saves nothing", async () => {
    // About 511 m north of Gupta General Store.
    const response = await checkIn({ sales_rep_id: rahul.id, outlet_id: GUPTA.id, lat: 28.6563, lng: GUPTA.lng });

    expect(response.status).toBe(400);
    expect(response.body.error.details).toEqual({ distance_meters: 511.5, allowed_radius_meters: 500 });
    expect(await prisma.visit.count()).toBe(0);
  });

  test("returns 404 for an unknown outlet or rep", async () => {
    const unknownOutlet = await checkIn({ sales_rep_id: rahul.id, outlet_id: "nope", lat: GUPTA.lat, lng: GUPTA.lng });
    const unknownRep = await checkIn({ sales_rep_id: "nope", outlet_id: GUPTA.id, lat: GUPTA.lat, lng: GUPTA.lng });

    expect(unknownOutlet.status).toBe(404);
    expect(unknownRep.status).toBe(404);
    expect(await prisma.visit.count()).toBe(0);
  });

  test("returns 400 for an invalid body", async () => {
    const response = await checkIn({ sales_rep_id: rahul.id, lat: 123 });

    expect(response.status).toBe(400);
    expect(response.body.error.details).toEqual([
      "outlet_id is required",
      "lat must be between -90 and 90",
      "lng is required",
    ]);
  });

  test("returns 400 for malformed JSON", async () => {
    const response = await request(app)
      .post("/api/v1/visits/check-in")
      .set("Content-Type", "application/json")
      .send('{"sales_rep_id":');

    expect(response.status).toBe(400);
  });
});
