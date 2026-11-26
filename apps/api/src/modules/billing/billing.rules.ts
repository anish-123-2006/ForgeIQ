export function calculateTaxPaise(taxablePaise:number,rateBps:number):number{
  if(!Number.isSafeInteger(taxablePaise)||taxablePaise<0) throw new Error('Taxable amount must be a non-negative integer number of paise.');
  if(!Number.isInteger(rateBps)||rateBps<0||rateBps>10000) throw new Error('GST rate must be between 0 and 10000 basis points.');
  const tax=Math.round(taxablePaise*rateBps/10000);
  if(!Number.isSafeInteger(tax)) throw new Error('Calculated tax exceeds the supported integer-paise range.');
  return tax;
}

export function formatFinancialYear(date:Date,startMonth:number):string{
  if(!Number.isInteger(startMonth)||startMonth<1||startMonth>12) throw new Error('Financial-year start month must be between 1 and 12.');
  const month=date.getUTCMonth()+1;const year=date.getUTCFullYear();const startYear=month>=startMonth?year:year-1;
  return `${startYear}-${String(startYear+1).slice(-2)}`;
}

export function addPaiseSafely(a:number,b:number):number{
  const result=a+b;if(!Number.isSafeInteger(result)||result<0)throw new Error('Money value exceeds the supported integer-paise range.');return result;
}
