import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../db/index.js', () => ({ pool: { query: vi.fn() } }));

import { convertQuantity } from './units.service.js';

type Unit = { id: string; code: string; dimension: string; is_active: boolean };
const unitRows: Unit[] = [
  { id: 'kg', code: 'kg', dimension: 'mass', is_active: true },
  { id: 'g', code: 'g', dimension: 'mass', is_active: true },
  { id: 'L', code: 'L', dimension: 'volume', is_active: true },
  { id: 'ml', code: 'ml', dimension: 'volume', is_active: true },
  { id: 'carton', code: 'carton', dimension: 'count', is_active: true },
  { id: 'pkt', code: 'pkt', dimension: 'count', is_active: true },
  { id: 'pc', code: 'pc', dimension: 'count', is_active: true },
];
const links = [
  { from_unit_id: 'g', to_unit_id: 'kg', factor: '0.001' },
  { from_unit_id: 'ml', to_unit_id: 'L', factor: '0.001' },
  { from_unit_id: 'carton', to_unit_id: 'pkt', factor: '20' },
  { from_unit_id: 'pkt', to_unit_id: 'pc', factor: '1' },
];

function fakeClient() {
  return {
    query: vi.fn(async (query: string, values: unknown[] = []) => {
      if (query.includes('SELECT id, code, dimension, is_active FROM units')) {
        return { rows: unitRows.filter((unit) => unit.id === values[0]) };
      }
      if (query.includes('SELECT c.from_unit_id,c.to_unit_id')) return { rows: links };
      return { rows: [] };
    }),
  };
}

describe('ForgeIQ unit conversion engine', () => {
  beforeEach(() => vi.clearAllMocks());

  it('converts grams to kilograms', async () => {
    await expect(convertQuantity(fakeClient(), 5000, 'g', 'kg')).resolves.toBeCloseTo(5);
  });

  it('supports inverse conversions', async () => {
    await expect(convertQuantity(fakeClient(), 1, 'kg', 'g')).resolves.toBeCloseTo(1000);
  });

  it('supports multi-step conversions within a dimension', async () => {
    await expect(convertQuantity(fakeClient(), 2, 'carton', 'pc')).resolves.toBeCloseTo(40);
  });

  it('rejects incompatible dimensions instead of guessing density', async () => {
    await expect(convertQuantity(fakeClient(), 1, 'kg', 'L')).rejects.toThrow(/different dimensions/);
  });

  it('rejects invalid quantities', async () => {
    await expect(convertQuantity(fakeClient(), 0, 'kg', 'g')).rejects.toThrow(/greater than zero/);
  });
});
