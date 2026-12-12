// Tests the geofence rule in VisitService WITHOUT a database: the service gets
// fake repositories through its constructor (dependency injection).
const VisitService = require("../../src/services/visit.service");
const { GEOFENCE_RADIUS_METERS } = require("../../src/services/visit.service");
const { EARTH_RADIUS_METERS } = require("../../src/utils/geo");
const { NotFoundError, BusinessRuleError } = require("../../src/utils/errors");

const OUTLET = { id: "outlet-1", name: "Gupta General Store", lat: 28.6517, lng: 77.1903 };
const REP = { id: "rep-1", name: "Rahul Verma" };

// Moving due north by d metres changes latitude by d / (metres per degree).
const METERS_PER_DEGREE_LAT = (EARTH_RADIUS_METERS * Math.PI) / 180;
function pointNorthOfOutlet(meters) {
  return { lat: OUTLET.lat + meters / METERS_PER_DEGREE_LAT, lng: OUTLET.lng };
}

function buildService({ rep = REP, outlet = OUTLET } = {}) {
  const visitRepository = {
    // jest.fn records every call, so tests can check whether a visit was saved.
    create: jest.fn(async (data) => ({ id: "visit-1", checkedInAt: new Date(), ...data })),
  };
  const service = new VisitService({
    salesRepRepository: { findById: async () => rep },
    outletRepository: { findById: async () => outlet },
    visitRepository,
  });
  return { service, visitRepository };
}

describe("VisitService.checkIn", () => {
  test("the geofence radius is 500 m", () => {
    expect(GEOFENCE_RADIUS_METERS).toBe(500);
  });

  test("accepts a check-in at the outlet's exact location and saves the visit", async () => {
    const { service, visitRepository } = buildService();
    const visit = await service.checkIn({ salesRepId: REP.id, outletId: OUTLET.id, location: OUTLET });

    expect(visit.distanceMeters).toBe(0);
    expect(visitRepository.create).toHaveBeenCalledTimes(1);
  });

  test("accepts a check-in just inside the geofence (499.99 m)", async () => {
    const { service, visitRepository } = buildService();
    const visit = await service.checkIn({
      salesRepId: REP.id,
      outletId: OUTLET.id,
      location: pointNorthOfOutlet(499.99),
    });

    expect(visit.distanceMeters).toBeCloseTo(499.99, 1);
    expect(visitRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({ salesRepId: REP.id, outletId: OUTLET.id })
    );
  });

  test("rejects a check-in just outside the geofence (500.01 m) and saves nothing", async () => {
    const { service, visitRepository } = buildService();
    const attempt = service.checkIn({
      salesRepId: REP.id,
      outletId: OUTLET.id,
      location: pointNorthOfOutlet(500.01),
    });

    await expect(attempt).rejects.toBeInstanceOf(BusinessRuleError);
    expect(visitRepository.create).not.toHaveBeenCalled();
  });

  test("a rejection reports the distance and the allowed radius", async () => {
    const { service } = buildService();
    const error = await service
      .checkIn({ salesRepId: REP.id, outletId: OUTLET.id, location: pointNorthOfOutlet(800) })
      .catch((e) => e);

    expect(error.statusCode).toBe(422);
    expect(error.details).toEqual({ distance_meters: 800, allowed_radius_meters: 500 });
  });

  test("500.04 m is displayed as 500.1 m, never as 500 m", async () => {
    const { service } = buildService();
    const error = await service
      .checkIn({ salesRepId: REP.id, outletId: OUTLET.id, location: pointNorthOfOutlet(500.04) })
      .catch((e) => e);

    expect(error.details.distance_meters).toBe(500.1);
  });

  test("returns 404 for an unknown rep", async () => {
    const { service, visitRepository } = buildService({ rep: null });
    const attempt = service.checkIn({ salesRepId: "nope", outletId: OUTLET.id, location: OUTLET });

    await expect(attempt).rejects.toBeInstanceOf(NotFoundError);
    expect(visitRepository.create).not.toHaveBeenCalled();
  });

  test("returns 404 for an unknown outlet", async () => {
    const { service } = buildService({ outlet: null });
    const attempt = service.checkIn({ salesRepId: REP.id, outletId: "nope", location: OUTLET });

    await expect(attempt).rejects.toThrow("Outlet nope not found");
  });
});
