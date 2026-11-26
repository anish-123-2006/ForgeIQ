import { pool } from '../../db/index.js';
import { calculateInvoiceOutstanding, summarizeAllocations } from './payments.rules.js';

const httpError = (message: string, status = 400) => Object.assign(new Error(message), { status });
const safePaise = (value: unknown, label: string) => {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n <= 0) throw httpError(`${label} must be a positive integer number of paise.`);
  return n;
};

export interface PaymentAllocationInput { invoiceId: string; amountPaise: number }

export async function createPayment(actorUserId: string, input: {
  customerId: string; paymentDate?: string; amountPaise: number; paymentMethod: string;
  referenceNumber?: string; notes?: string; allocations: PaymentAllocationInput[];
}) {
  const amount = safePaise(input.amountPaise, 'Payment amount');
  const methods = ['cash', 'bank_transfer', 'upi', 'cheque', 'card', 'other'];
  if (!methods.includes(input.paymentMethod)) throw httpError('Select a supported payment method.');
  let allocationSummary: { allocatedPaise: number; unallocatedPaise: number };
  try { allocationSummary = summarizeAllocations(amount, input.allocations); }
  catch (error) { throw httpError((error as Error).message); }
  const { allocatedPaise: allocationTotal, unallocatedPaise } = allocationSummary;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const customer = await client.query('SELECT id,name FROM customers WHERE id=$1 AND is_active=true FOR SHARE', [input.customerId]);
    if (!customer.rowCount) throw httpError('Select an active customer.', 404);
    const invoiceIds = input.allocations.map((a) => a.invoiceId).sort();
    const invoiceRows = await client.query(`SELECT id,invoice_number,customer_id,status,total_paise
      FROM invoices WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE`, [invoiceIds]);
    if (invoiceRows.rowCount !== invoiceIds.length) throw httpError('One or more invoices were not found.', 404);
    const invoiceMap = new Map(invoiceRows.rows.map((row: any) => [row.id, row]));
    for (const allocation of input.allocations) {
      const invoice = invoiceMap.get(allocation.invoiceId);
      if (invoice.customer_id !== input.customerId) throw httpError(`Invoice ${invoice.invoice_number} belongs to another customer.`, 409);
      if (invoice.status !== 'issued') throw httpError(`Invoice ${invoice.invoice_number} is not open for payment allocation.`, 409);
      const already = await client.query(`SELECT COALESCE(SUM(pa.amount_paise),0)::bigint AS paid
        FROM payment_allocations pa JOIN payments p ON p.id=pa.payment_id
        LEFT JOIN payment_reversals pr ON pr.payment_id=p.id
        WHERE pa.invoice_id=$1 AND pr.id IS NULL`, [allocation.invoiceId]);
      const outstanding = calculateInvoiceOutstanding(Number(invoice.total_paise), Number(already.rows[0].paid));
      if (allocation.amountPaise > outstanding) throw httpError(`Allocation to ${invoice.invoice_number} exceeds its outstanding balance of ${outstanding} paise.`, 409);
    }
    const seq = await client.query("SELECT nextval('forgeiq_payment_number_seq') AS n");
    const paymentNumber = `PAY-${new Date().getFullYear()}-${String(seq.rows[0].n).padStart(5, '0')}`;
    const payment = await client.query(`INSERT INTO payments(payment_number,customer_id,payment_date,amount_paise,payment_method,reference_number,notes,received_by)
      VALUES($1,$2,COALESCE($3::date,CURRENT_DATE),$4,$5,$6,$7,$8)
      RETURNING id,payment_number AS "paymentNumber",customer_id AS "customerId",payment_date AS "paymentDate",amount_paise AS "amountPaise",payment_method AS "paymentMethod",reference_number AS "referenceNumber"`,
    [paymentNumber, input.customerId, input.paymentDate ?? null, amount, input.paymentMethod, input.referenceNumber?.trim() || null, input.notes?.trim() || '', actorUserId]);
    for (const allocation of input.allocations) {
      await client.query(`INSERT INTO payment_allocations(payment_id,invoice_id,amount_paise) VALUES($1,$2,$3)`, [payment.rows[0].id, allocation.invoiceId, allocation.amountPaise]);
    }
    await client.query(`INSERT INTO audit_events(actor_user_id,action,target_type,target_id,metadata)
      VALUES($1,'payments.receipt_recorded','payment',$2,$3::jsonb)`,
    [actorUserId, payment.rows[0].id, JSON.stringify({ paymentNumber, customerId: input.customerId, amountPaise: amount, allocatedPaise: allocationTotal, unallocatedPaise, allocations: input.allocations })]);
    await client.query('COMMIT');
    return { ...payment.rows[0], amountPaise: amount, allocatedPaise: allocationTotal, unallocatedPaise };
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}

export async function listPayments(customerId?: string) {
  const result = await pool.query(`SELECT p.id,p.payment_number AS "paymentNumber",p.customer_id AS "customerId",c.name AS "customerName",
    p.payment_date AS "paymentDate",p.amount_paise AS "amountPaise",p.payment_method AS "paymentMethod",p.reference_number AS "referenceNumber",
    p.notes,p.created_at AS "createdAt",u.full_name AS "receivedBy",pr.reason AS "reversalReason",pr.reversed_at AS "reversedAt",
    COALESCE(SUM(pa.amount_paise),0)::bigint AS "allocatedPaise",
    COALESCE(json_agg(json_build_object('invoiceId',i.id,'invoiceNumber',i.invoice_number,'amountPaise',pa.amount_paise)
      ORDER BY i.invoice_number) FILTER(WHERE pa.id IS NOT NULL),'[]'::json) AS allocations
    FROM payments p JOIN customers c ON c.id=p.customer_id LEFT JOIN users u ON u.id=p.received_by
    LEFT JOIN payment_allocations pa ON pa.payment_id=p.id LEFT JOIN invoices i ON i.id=pa.invoice_id
    LEFT JOIN payment_reversals pr ON pr.payment_id=p.id
    WHERE ($1::uuid IS NULL OR p.customer_id=$1)
    GROUP BY p.id,c.name,u.full_name,pr.reason,pr.reversed_at ORDER BY p.payment_date DESC,p.created_at DESC LIMIT 500`, [customerId ?? null]);
  return result.rows;
}

export async function listReceivables() {
  const result = await pool.query(`WITH applied AS (
      SELECT pa.invoice_id,SUM(pa.amount_paise)::bigint AS paid_paise
      FROM payment_allocations pa JOIN payments p ON p.id=pa.payment_id
      LEFT JOIN payment_reversals pr ON pr.payment_id=p.id WHERE pr.id IS NULL GROUP BY pa.invoice_id
    )
    SELECT i.id AS "invoiceId",i.invoice_number AS "invoiceNumber",i.invoice_date AS "invoiceDate",i.customer_id AS "customerId",
      c.name AS "customerName",c.state,i.total_paise AS "totalPaise",COALESCE(a.paid_paise,0)::bigint AS "paidPaise",
      (i.total_paise-COALESCE(a.paid_paise,0))::bigint AS "outstandingPaise",
      GREATEST(0,CURRENT_DATE-i.invoice_date)::integer AS "ageDays",
      CASE WHEN CURRENT_DATE-i.invoice_date <= 30 THEN '0-30'
        WHEN CURRENT_DATE-i.invoice_date <= 60 THEN '31-60'
        WHEN CURRENT_DATE-i.invoice_date <= 90 THEN '61-90' ELSE '90+' END AS "ageingBucket"
    FROM invoices i JOIN customers c ON c.id=i.customer_id LEFT JOIN applied a ON a.invoice_id=i.id
    WHERE i.status='issued' AND i.total_paise-COALESCE(a.paid_paise,0)>0
    ORDER BY i.invoice_date ASC,i.invoice_number`);
  const rows = result.rows;
  const totals = rows.reduce((acc: any, row: any) => {
    acc.totalPaise += Number(row.outstandingPaise);
    acc[row.ageingBucket] += Number(row.outstandingPaise);
    return acc;
  }, { totalPaise: 0, '0-30': 0, '31-60': 0, '61-90': 0, '90+': 0 });
  return { invoices: rows, totals, ageingPolicy: 'Age is measured from invoice date because the current benchmark does not specify customer credit terms or due dates.' };
}

export async function reversePayment(actorUserId: string, paymentId: string, reason: string) {
  if (reason.trim().length < 3) throw httpError('Provide a reversal reason of at least 3 characters.');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const payment = await client.query('SELECT id,payment_number,amount_paise FROM payments WHERE id=$1 FOR UPDATE', [paymentId]);
    if (!payment.rows[0]) throw httpError('Payment not found.', 404);
    const already = await client.query('SELECT id FROM payment_reversals WHERE payment_id=$1', [paymentId]);
    if (already.rowCount) throw httpError('This payment has already been reversed.', 409);
    const reversal = await client.query(`INSERT INTO payment_reversals(payment_id,reason,reversed_by)
      VALUES($1,$2,$3) RETURNING id,reversed_at AS "reversedAt"`, [paymentId, reason.trim(), actorUserId]);
    await client.query(`INSERT INTO audit_events(actor_user_id,action,target_type,target_id,metadata)
      VALUES($1,'payments.receipt_reversed','payment',$2,$3::jsonb)`,
    [actorUserId, paymentId, JSON.stringify({ paymentNumber: payment.rows[0].payment_number, amountPaise: Number(payment.rows[0].amount_paise), reason: reason.trim(), reversalId: reversal.rows[0].id })]);
    await client.query('COMMIT');
    return { paymentId, paymentNumber: payment.rows[0].payment_number, status: 'reversed', ...reversal.rows[0] };
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}

export async function getCustomerStatement(customerId: string) {
  const customer = await pool.query('SELECT id,code,name,state FROM customers WHERE id=$1', [customerId]);
  if (!customer.rowCount) throw httpError('Customer not found.', 404);
  const result = await pool.query(`WITH events AS (
      SELECT i.id,i.invoice_number AS reference,i.invoice_date AS "entryDate",'invoice'::text AS type,
        i.total_paise::bigint AS debit_paise,0::bigint AS credit_paise,0 AS event_order
      FROM invoices i WHERE i.customer_id=$1
      UNION ALL
      SELECT p.id,p.payment_number AS reference,p.payment_date AS "entryDate",'payment'::text AS type,
        0::bigint AS debit_paise,p.amount_paise::bigint AS credit_paise,1 AS event_order
      FROM payments p WHERE p.customer_id=$1
      UNION ALL
      SELECT pr.id,p.payment_number || ' reversal' AS reference,pr.reversed_at::date AS "entryDate",'payment_reversal'::text AS type,
        p.amount_paise::bigint AS debit_paise,0::bigint AS credit_paise,2 AS event_order
      FROM payment_reversals pr JOIN payments p ON p.id=pr.payment_id WHERE p.customer_id=$1
    )
    SELECT id,reference,"entryDate",type,debit_paise,credit_paise,
      SUM(debit_paise-credit_paise) OVER (ORDER BY "entryDate",event_order,reference ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW)::bigint AS balance_paise
    FROM events ORDER BY "entryDate",event_order,reference`, [customerId]);
  return { customer: customer.rows[0], entries: result.rows };
}
