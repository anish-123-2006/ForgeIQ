import { describe, expect, it } from 'vitest';
import { calculateInvoiceOutstanding, summarizeAllocations } from './payments.rules.js';

describe('payment allocation rules', () => {
  it('allocates a partial receipt and keeps the unallocated remainder explicit', () => {
    expect(summarizeAllocations(500000, [
      { invoiceId: 'invoice-a', amountPaise: 250000 },
      { invoiceId: 'invoice-b', amountPaise: 125000 },
    ])).toEqual({ allocatedPaise: 375000, unallocatedPaise: 125000 });
  });

  it('rejects allocations greater than the receipt', () => {
    expect(() => summarizeAllocations(400000, [{ invoiceId: 'invoice-a', amountPaise: 400001 }]))
      .toThrow('Invoice allocations cannot exceed the receipt amount.');
  });

  it('rejects duplicate invoice allocation lines', () => {
    expect(() => summarizeAllocations(400000, [
      { invoiceId: 'invoice-a', amountPaise: 100000 },
      { invoiceId: 'invoice-a', amountPaise: 100000 },
    ])).toThrow('Each invoice can appear only once in a payment allocation.');
  });

  it('reconciles the NIT benchmark partial payment to ₹3,875 outstanding', () => {
    expect(calculateInvoiceOutstanding(787500, 400000)).toBe(387500);
  });
});
