import { describe, expect, it } from 'vitest';
import { addPaiseSafely, calculateTaxPaise, formatFinancialYear } from './billing.rules.js';

describe('billing monetary and financial-year rules',()=>{
  it('calculates the benchmark GST amounts in integer paise',()=>{
    expect(calculateTaxPaise(750000,250)).toBe(18750);
    expect(calculateTaxPaise(750000,500)).toBe(37500);
  });
  it('uses the configured financial-year start month',()=>{
    expect(formatFinancialYear(new Date('2026-11-25T00:00:00Z'),4)).toBe('2026-27');
    expect(formatFinancialYear(new Date('2026-02-25T00:00:00Z'),4)).toBe('2025-26');
  });
  it('rejects unsafe money arithmetic',()=>{
    expect(()=>addPaiseSafely(Number.MAX_SAFE_INTEGER,1)).toThrow();
    expect(()=>calculateTaxPaise(100,-1)).toThrow();
  });
});
