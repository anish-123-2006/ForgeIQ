export interface AllocationAmount { invoiceId: string; amountPaise: number }

export function summarizeAllocations(receiptPaise: number, allocations: AllocationAmount[]) {
  if (!Number.isSafeInteger(receiptPaise) || receiptPaise <= 0) {
    throw new Error('Payment amount must be a positive integer number of paise.');
  }
  const invoiceIds = allocations.map((line) => line.invoiceId);
  if (new Set(invoiceIds).size !== invoiceIds.length) {
    throw new Error('Each invoice can appear only once in a payment allocation.');
  }
  let allocatedPaise = 0;
  for (const line of allocations) {
    if (!line.invoiceId || !Number.isSafeInteger(line.amountPaise) || line.amountPaise <= 0) {
      throw new Error('Each invoice allocation must be a positive integer number of paise.');
    }
    allocatedPaise += line.amountPaise;
    if (!Number.isSafeInteger(allocatedPaise)) throw new Error('Allocation total exceeds the supported integer-paise range.');
  }
  if (allocatedPaise > receiptPaise) throw new Error('Invoice allocations cannot exceed the receipt amount.');
  return { allocatedPaise, unallocatedPaise: receiptPaise - allocatedPaise };
}

export function calculateInvoiceOutstanding(totalPaise: number, allocatedPaise: number) {
  if (!Number.isSafeInteger(totalPaise) || totalPaise < 0 || !Number.isSafeInteger(allocatedPaise) || allocatedPaise < 0) {
    throw new Error('Invoice and allocation amounts must be non-negative integer paise.');
  }
  if (allocatedPaise > totalPaise) throw new Error('Invoice allocations exceed the invoice total.');
  return totalPaise - allocatedPaise;
}
