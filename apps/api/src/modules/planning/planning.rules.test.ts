import { describe, expect, it } from 'vitest';
import { calculatePlanQuantities } from './planning.rules.js';

describe('production planning quantities', () => {
  it('recommends two 200-packet batches for 320 demand and 88 available packets', () => {
    const result = calculatePlanQuantities({ approvedDemand: 320, submittedDemand: 0, includeSubmittedDemand: false,
      reservedForDemand: 0, onHand: 88, totalReserved: 0, expectedGoodOutputPerBatch: 200 });
    expect(result.netProductionQuantity).toBe(232);
    expect(result.recommendedBatches).toBe(2);
    expect(result.expectedSurplus).toBe(168);
  });

  it('does not double-count finished goods already reserved for the same approved demand', () => {
    const result = calculatePlanQuantities({ approvedDemand: 150, submittedDemand: 0, includeSubmittedDemand: false,
      reservedForDemand: 150, onHand: 238, totalReserved: 150, expectedGoodOutputPerBatch: 200 });
    expect(result.available).toBe(88);
    expect(result.uncoveredDemand).toBe(0);
    expect(result.netProductionQuantity).toBe(0);
    expect(result.recommendedBatches).toBe(0);
  });

  it('includes submitted demand only when explicitly requested', () => {
    const base = { approvedDemand: 100, submittedDemand: 80, reservedForDemand: 0, onHand: 50, totalReserved: 0, expectedGoodOutputPerBatch: 100 };
    expect(calculatePlanQuantities({ ...base, includeSubmittedDemand: false }).netProductionQuantity).toBe(50);
    expect(calculatePlanQuantities({ ...base, includeSubmittedDemand: true }).netProductionQuantity).toBe(130);
  });

  it('rejects a zero expected output', () => {
    expect(() => calculatePlanQuantities({ approvedDemand: 1, submittedDemand: 0, includeSubmittedDemand: false,
      reservedForDemand: 0, onHand: 0, totalReserved: 0, expectedGoodOutputPerBatch: 0 })).toThrow();
  });
});
