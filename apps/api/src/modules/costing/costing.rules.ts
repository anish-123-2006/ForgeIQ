export interface CostLayer { quantity: number; ratePaise: number }
export interface LedgerCostEvent { quantity: number; ratePaise: number | null }

export function movingAverageRate(events: LedgerCostEvent[]): number {
  let quantityOnHand = 0;
  let valuePaise = 0;
  for (const event of events) {
    if (!Number.isFinite(event.quantity) || Math.abs(event.quantity) < 1e-12) continue;
    if (event.quantity > 0) {
      if (event.ratePaise === null || !Number.isFinite(event.ratePaise) || event.ratePaise < 0) {
        throw new Error('A positive stock receipt has no valid valuation rate.');
      }
      quantityOnHand += event.quantity;
      valuePaise += event.quantity * event.ratePaise;
    } else {
      const issue = Math.abs(event.quantity);
      if (issue > quantityOnHand + 1e-6) throw new Error('Stock ledger contains a negative quantity during costing.');
      const average = quantityOnHand > 0 ? valuePaise / quantityOnHand : 0;
      quantityOnHand -= issue;
      valuePaise = Math.max(0, valuePaise - issue * average);
    }
  }
  if (quantityOnHand <= 1e-9) throw new Error('No valued stock is available for this production issue.');
  return valuePaise / quantityOnHand;
}

export function fifoIssueCost(events: LedgerCostEvent[], issueQuantity: number): { amountPaise: number; unitRatePaise: number } {
  if (!Number.isFinite(issueQuantity) || issueQuantity <= 0) throw new Error('Issue quantity must be positive.');
  const layers: CostLayer[] = [];
  for (const event of events) {
    if (event.quantity > 0) {
      if (event.ratePaise === null || !Number.isFinite(event.ratePaise) || event.ratePaise < 0) throw new Error('A positive stock receipt has no valid valuation rate.');
      layers.push({ quantity: event.quantity, ratePaise: event.ratePaise });
    } else if (event.quantity < 0) {
      let toConsume = Math.abs(event.quantity);
      for (const layer of layers) {
        const used = Math.min(layer.quantity, toConsume);
        layer.quantity -= used;
        toConsume -= used;
        if (toConsume <= 1e-9) break;
      }
      if (toConsume > 1e-6) throw new Error('Stock ledger contains a negative quantity during FIFO costing.');
    }
  }
  let required = issueQuantity;
  let amountPaise = 0;
  for (const layer of layers) {
    const used = Math.min(layer.quantity, required);
    amountPaise += used * layer.ratePaise;
    required -= used;
    if (required <= 1e-9) break;
  }
  if (required > 1e-6) throw new Error('Insufficient valued stock layers for FIFO costing.');
  const rounded = Math.round(amountPaise);
  if (!Number.isSafeInteger(rounded)) throw new Error('Cost exceeds the supported integer-paise range.');
  return { amountPaise: rounded, unitRatePaise: rounded / issueQuantity };
}

export function lastPurchaseRate(events: LedgerCostEvent[]): number {
  const inbound = [...events].reverse().find((event) => event.quantity > 0 && event.ratePaise !== null);
  if (!inbound || inbound.ratePaise === null) throw new Error('No purchase/opening rate is available for last-purchase valuation.');
  return inbound.ratePaise;
}
