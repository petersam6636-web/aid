import test from "node:test";
import assert from "node:assert/strict";
import {
  addressSignature,
  buildAddressQueries,
  enrichProjectsWithDistances,
  formatDistance,
  hasAddressContent,
  haversineMeters,
  isValidCoordinates,
  resolveDistanceMeters,
  shouldClearStaleGpsCoords,
  sortByDistance,
} from "./geo";

test("isValidCoordinates validates bounds and finiteness", () => {
  assert.equal(isValidCoordinates(5.556, -0.1815), true);
  assert.equal(isValidCoordinates(-90, 180), true);
  assert.equal(isValidCoordinates(91, 0), false);
  assert.equal(isValidCoordinates(0, -181), false);
  assert.equal(isValidCoordinates(null, -0.18), false);
  assert.equal(isValidCoordinates(Number.NaN, 0), false);
});

test("haversineMeters calculates zero for same spot and realistic distances", () => {
  assert.equal(haversineMeters(5.556, -0.1815, 5.556, -0.1815), 0);

  // Accra to Kumasi is roughly 200 km straight-line
  const accraKumasi = haversineMeters(5.6037, -0.187, 6.6885, -1.6244);
  assert.ok(accraKumasi > 190_000 && accraKumasi < 210_000);

  // Nearby point (~111 m north per 0.001 degree latitude)
  const shortDist = haversineMeters(5.556, -0.1815, 5.557, -0.1815);
  assert.ok(shortDist > 105 && shortDist < 120);
});

test("resolveDistanceMeters prefers consistent Haversine when both coords valid", () => {
  const exact = haversineMeters(5.556, -0.1815, 5.557, -0.1815);
  // Overrides stale RPC value
  const resolved = resolveDistanceMeters(5.556, -0.1815, 5.557, -0.1815, 9999);
  assert.equal(resolved, exact);

  // Computes even when fallback RPC distance is null
  assert.equal(resolveDistanceMeters(5.556, -0.1815, 5.557, -0.1815, null), exact);

  // Falls back to RPC when project coords are missing
  assert.equal(resolveDistanceMeters(5.556, -0.1815, null, null, 450), 450);

  // Returns null when neither coords nor valid fallback exist
  assert.equal(resolveDistanceMeters(null, null, 5.557, -0.1815, null), null);
});

test("sortByDistance orders closest first and puts nulls last", () => {
  const items = [
    { id: "unknown", distance: null },
    { id: "far", distance: 4200 },
    { id: "near", distance: 120 },
    { id: "mid", distance: 950 },
  ];
  const sorted = sortByDistance(items, (item) => item.distance);
  assert.deepEqual(
    sorted.map((i) => i.id),
    ["near", "mid", "far", "unknown"],
  );
});

test("formatDistance formats meters and kilometers consistently", () => {
  assert.equal(formatDistance(0), "0 m away");
  assert.equal(formatDistance(142.6), "143 m away");
  assert.equal(formatDistance(999.4), "999 m away");
  assert.equal(formatDistance(1000), "1.0 km away");
  assert.equal(formatDistance(2460), "2.5 km away");
  assert.equal(formatDistance(-10), "");
  assert.equal(formatDistance(Number.NaN), "");
});

test("buildAddressQueries orders specific to broad without bare country fallback", () => {
  const queries = buildAddressQueries({
    suburb: "East Legon",
    village: "",
    town: "Madina",
    city: "Accra",
    country: "Ghana",
  });
  assert.equal(queries[0], "East Legon, Madina, Accra, Ghana");
  assert.ok(queries.includes("Madina, Accra, Ghana"));
  assert.ok(queries.includes("Accra, Ghana"));
  assert.equal(queries.includes("Ghana"), false);

  const countryOnly = buildAddressQueries({ country: "Ghana" });
  assert.deepEqual(countryOnly, ["Ghana"]);
});

test("addressSignature and hasAddressContent normalize whitespace and casing", () => {
  assert.equal(
    addressSignature({ country: " Ghana ", city: "Accra", suburb: "Osu" }),
    addressSignature({ country: "ghana", city: "accra", suburb: "osu" }),
  );
  assert.equal(hasAddressContent({ city: "  " }), false);
  assert.equal(hasAddressContent({ town: "Kasoa" }), true);
});

test("shouldClearStaleGpsCoords detects when user edits to a different town/city", () => {
  const detected = {
    country: "Ghana",
    city: "Accra",
    town: "",
    village: "",
    suburb: "East Legon",
  };
  assert.equal(
    shouldClearStaleGpsCoords(detected, { ...detected, suburb: "Osu" }),
    false,
  );
  assert.equal(
    shouldClearStaleGpsCoords(detected, { ...detected, city: "Kumasi" }),
    true,
  );
  assert.equal(
    shouldClearStaleGpsCoords(detected, { ...detected, town: "Cape Coast" }),
    true,
  );
  assert.equal(shouldClearStaleGpsCoords(null, { city: "Kumasi" }), false);
});

test("enrichProjectsWithDistances computes, sorts, and skips redundant updates", () => {
  const initial = [
    { id: "far", latitude: 5.631, longitude: -0.095, distance_meters: null, distance_km: null },
    { id: "near", latitude: 5.556, longitude: -0.1815, distance_meters: null, distance_km: null },
  ];

  const first = enrichProjectsWithDistances(initial, 5.556, -0.1815);
  assert.equal(first.changed, true);
  assert.deepEqual(
    first.projects.map((p) => p.id),
    ["near", "far"],
  );
  assert.equal(first.projects[0].distance_meters, 0);
  assert.ok((first.projects[1].distance_meters ?? 0) > 10_000);

  // Calling again with same coords reports no change and returns same reference
  const second = enrichProjectsWithDistances(first.projects, 5.556, -0.1815);
  assert.equal(second.changed, false);
  assert.equal(second.projects, first.projects);
});
