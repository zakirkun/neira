import test from 'node:test';
import assert from 'node:assert/strict';
import { computeHaversineKm, isValidLatLng, slugifyPlaceName } from './geo.util';

test('computeHaversineKm computes accurate distance between Banda Neira and Ambon', () => {
  // Banda Neira (-4.5246, 129.8960) to Ambon (-3.6954, 128.1814) is ~211 km
  const dist = computeHaversineKm(-4.5246, 129.896, -3.6954, 128.1814);
  assert.ok(dist > 200 && dist < 225, `Unexpected distance: ${dist}`);
});

test('isValidLatLng and slugifyPlaceName validate and normalize place fields', () => {
  assert.equal(isValidLatLng(-4.5246, 129.896), true);
  assert.equal(isValidLatLng(95, 129.896), false);
  assert.equal(slugifyPlaceName('Benteng Belgica — Banda Neira!'), 'benteng-belgica-banda-neira');
});
