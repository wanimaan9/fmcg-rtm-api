const { haversineDistanceMeters, toRadians, EARTH_RADIUS_METERS } = require("../../src/utils/geo");

// Real coordinates from prisma/seed.js (Karol Bagh beat).
const GUPTA_GENERAL_STORE = { lat: 28.6517, lng: 77.1903 };
const AGGARWAL_KIRANA_BHANDAR = { lat: 28.6538, lng: 77.1885 };

describe("toRadians", () => {
  test("converts 180 degrees to PI radians", () => {
    expect(toRadians(180)).toBeCloseTo(Math.PI, 10);
  });

  test("converts 0 degrees to 0 radians", () => {
    expect(toRadians(0)).toBe(0);
  });
});

describe("haversineDistanceMeters", () => {
  test("returns 0 for the same point", () => {
    expect(haversineDistanceMeters(GUPTA_GENERAL_STORE, GUPTA_GENERAL_STORE)).toBe(0);
  });

  test("gives the same distance in both directions", () => {
    const there = haversineDistanceMeters(GUPTA_GENERAL_STORE, AGGARWAL_KIRANA_BHANDAR);
    const back = haversineDistanceMeters(AGGARWAL_KIRANA_BHANDAR, GUPTA_GENERAL_STORE);
    expect(there).toBeCloseTo(back, 6);
  });

  test("one degree of latitude equals R * PI / 180 (about 111,195 m)", () => {
    // Derivable by hand: an arc of 1 degree on a sphere of radius R.
    const expected = (EARTH_RADIUS_METERS * Math.PI) / 180;
    const actual = haversineDistanceMeters({ lat: 0, lng: 0 }, { lat: 1, lng: 0 });
    expect(actual).toBeCloseTo(expected, 3);
  });

  test("measures a short distance between two seeded outlets (about 292 m)", () => {
    const distance = haversineDistanceMeters(GUPTA_GENERAL_STORE, AGGARWAL_KIRANA_BHANDAR);
    expect(distance).toBeGreaterThan(290);
    expect(distance).toBeLessThan(295);
  });

  test("measures a long distance: Delhi to Mumbai is about 1,148 km", () => {
    const delhi = { lat: 28.6139, lng: 77.209 };
    const mumbai = { lat: 19.076, lng: 72.8777 };
    const distanceKm = haversineDistanceMeters(delhi, mumbai) / 1000;
    expect(distanceKm).toBeGreaterThan(1140);
    expect(distanceKm).toBeLessThan(1160);
  });

  test("one degree of longitude is shorter in Delhi than at the equator", () => {
    // Proves we are not treating degrees as a flat grid (plain Pythagoras).
    const atEquator = haversineDistanceMeters({ lat: 0, lng: 77 }, { lat: 0, lng: 78 });
    const atDelhi = haversineDistanceMeters({ lat: 28.65, lng: 77 }, { lat: 28.65, lng: 78 });

    expect(atDelhi).toBeLessThan(atEquator);
    // Shrinks by cos(latitude): cos(28.65 degrees) is about 0.8776.
    expect(atDelhi / atEquator).toBeCloseTo(Math.cos(toRadians(28.65)), 3);
  });
});
