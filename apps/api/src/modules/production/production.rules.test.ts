import { describe, expect, it } from 'vitest';
import { exceedsTolerance, percentageVariance } from './production.rules.js';

describe('production variance rules',()=>{
  it('calculates benchmark yield and oil consumption variance',()=>{
    expect(percentageVariance(200,188)).toBeCloseTo(-6);
    expect(percentageVariance(10,10.5)).toBeCloseTo(5);
  });
  it('flags only values strictly outside the configured tolerance',()=>{
    expect(exceedsTolerance(-6,3)).toBe(true);
    expect(exceedsTolerance(5,3)).toBe(true);
    expect(exceedsTolerance(3,3)).toBe(false);
  });
});
