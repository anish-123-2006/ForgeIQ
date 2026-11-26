import { describe, expect, it } from 'vitest';
import { fifoIssueCost, lastPurchaseRate, movingAverageRate } from './costing.rules.js';

describe('production costing valuation rules', () => {
  const events = [
    { quantity: 100, ratePaise: 4200 },
    { quantity: 60, ratePaise: 4500 },
  ];
  it('calculates weighted average from opening and purchase layers', () => {
    expect(movingAverageRate(events)).toBe(4312.5);
    // 40 kg at 4312.5 paise/kg is exactly 172500 paise (₹1,725).
    expect(Math.round(40 * movingAverageRate(events))).toBe(172500);
  });
  it('uses FIFO receipt layers for an issue', () => {
    expect(fifoIssueCost(events, 40)).toEqual({ amountPaise: 168000, unitRatePaise: 4200 });
  });
  it('uses the most recent valued inbound layer for last purchase price', () => {
    expect(lastPurchaseRate(events)).toBe(4500);
  });
});
