export interface PlanQuantityInput {
  approvedDemand: number;
  submittedDemand: number;
  includeSubmittedDemand: boolean;
  reservedForDemand: number;
  onHand: number;
  totalReserved: number;
  expectedGoodOutputPerBatch: number;
}
export interface PlanQuantityResult {
  includedDemand: number;
  available: number;
  uncoveredDemand: number;
  netProductionQuantity: number;
  recommendedBatches: number;
  expectedSurplus: number;
}

export function calculatePlanQuantities(input: PlanQuantityInput): PlanQuantityResult {
  const values = [input.approvedDemand, input.submittedDemand, input.reservedForDemand, input.onHand, input.totalReserved];
  if (values.some((value) => !Number.isFinite(value) || value < 0)) throw new Error('Planning quantities must be finite and non-negative.');
  if (!(input.expectedGoodOutputPerBatch > 0) || !Number.isFinite(input.expectedGoodOutputPerBatch)) {
    throw new Error('Expected good output per batch must be greater than zero.');
  }
  const includedDemand = input.approvedDemand + (input.includeSubmittedDemand ? input.submittedDemand : 0);
  const available = Math.max(0, input.onHand - input.totalReserved);
  const uncoveredDemand = Math.max(0, includedDemand - input.reservedForDemand);
  const netProductionQuantity = Math.max(0, uncoveredDemand - available);
  const recommendedBatches = Math.ceil(netProductionQuantity / input.expectedGoodOutputPerBatch);
  const expectedSurplus = Math.max(0, recommendedBatches * input.expectedGoodOutputPerBatch - netProductionQuantity);
  return { includedDemand, available, uncoveredDemand, netProductionQuantity, recommendedBatches, expectedSurplus };
}
