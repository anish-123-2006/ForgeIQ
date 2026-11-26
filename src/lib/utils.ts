import {clsx,type ClassValue} from 'clsx';import {twMerge} from 'tailwind-merge';
export const cn=(...a:ClassValue[])=>twMerge(clsx(a));
export const inr=(p:number)=>'₹'+(p/100).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
export const csv = (name: string, rows: (string | number | null | undefined)[][]) => {
  const quote = (value: string | number | null | undefined) => {
    const raw = String(value ?? '');
    return /[",\r\n]/.test(raw) ? `"${raw.replace(/"/g, '""')}"` : raw;
  };
  const content = rows.map((row) => row.map(quote).join(',')).join('\r\n');
  const blob = new Blob([`\uFEFF${content}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${name}.csv`;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
};
