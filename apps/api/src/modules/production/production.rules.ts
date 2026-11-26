export function percentageVariance(expected:number,actual:number):number{
  if(!Number.isFinite(expected)||expected<=0||!Number.isFinite(actual)||actual<0) throw new Error('Expected and actual quantities are invalid.');
  return ((actual-expected)/expected)*100;
}
export function exceedsTolerance(variancePct:number,tolerancePct:number):boolean{
  if(!Number.isFinite(variancePct)||!Number.isFinite(tolerancePct)||tolerancePct<0) throw new Error('Variance or tolerance is invalid.');
  return Math.abs(variancePct)>tolerancePct;
}
