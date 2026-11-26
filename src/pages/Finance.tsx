import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Badge, Button, Card, Input, Select, Stat, Table } from '../components/ui';
import { apiRequest } from '../lib/api';
import { useAuth } from '../lib/auth';
import { inr } from '../lib/utils';

const errorText = (error: unknown) => error instanceof Error ? error.message : 'An unexpected error occurred.';
const toPaise = (rupees: string) => Math.round(Number(rupees) * 100);
function Feedback({ error, success }: { error: string; success: string }) {
  return <>{error && <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</div>}{success && <div role="status" className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{success}</div>}</>;
}

interface Receivable {
  invoiceId: string; invoiceNumber: string; invoiceDate: string; customerId: string; customerName: string; state: string;
  totalPaise: number; paidPaise: number; outstandingPaise: number; ageDays: number; ageingBucket: string;
}

export function PaymentsWorkspace() {
  const { can } = useAuth();
  const [customers, setCustomers] = useState<Array<{ id: string; name: string; state: string }>>([]);
  const [receivables, setReceivables] = useState<Receivable[]>([]);
  const [payments, setPayments] = useState<any[]>([]);
  const [customerId, setCustomerId] = useState('');
  const [amount, setAmount] = useState('4000');
  const [paymentDate, setPaymentDate] = useState(new Date().toISOString().slice(0, 10));
  const [method, setMethod] = useState('bank_transfer');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [allocations, setAllocations] = useState<Array<{ invoiceId: string; amount: string }>>([{ invoiceId: '', amount: '4000' }]);
  const [reversalReasons, setReversalReasons] = useState<Record<string, string>>({});
  const [statement, setStatement] = useState<any | null>(null);
  const [loading, setLoading] = useState(true); const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [success, setSuccess] = useState('');
  const canCreate = can('payments:create'); const canReverse = can('payments:reverse');
  const customerInvoices = useMemo(() => receivables.filter(r => r.customerId === customerId), [receivables, customerId]);
  const allocatedPaise = allocations.reduce((sum, line) => sum + (line.invoiceId && Number(line.amount) > 0 ? toPaise(line.amount) : 0), 0);
  const receiptPaise = amount.trim() ? toPaise(amount) : 0;

  const reload = async () => {
    setLoading(true); setError('');
    try {
      const [masterData, paymentData, receivableData] = await Promise.all([
        apiRequest<any>('/masters'), apiRequest<{ payments: any[] }>('/payments'), apiRequest<any>('/payments/receivables'),
      ]);
      setCustomers(masterData.customers ?? []); setPayments(paymentData.payments); setReceivables(receivableData.invoices);
      setCustomerId(old => old || masterData.customers?.[0]?.id || '');
    } catch (e) { setError(errorText(e)); } finally { setLoading(false); }
  };
  useEffect(() => { void reload(); }, []);
  useEffect(() => {
    const valid = new Set(customerInvoices.map(row => row.invoiceId));
    setAllocations(old => old.map(line => ({ ...line, invoiceId: valid.has(line.invoiceId) ? line.invoiceId : customerInvoices[0]?.invoiceId ?? '' })));
  }, [customerId, receivables.length]);
  const action = async (fn: () => Promise<any>, message: string) => {
    setBusy(true); setError(''); setSuccess('');
    try { await fn(); setSuccess(message); await reload(); }
    catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const normalized = allocations.filter(line => line.invoiceId && Number(line.amount) > 0).map(line => ({ invoiceId: line.invoiceId, amountPaise: toPaise(line.amount) }));
    await action(() => apiRequest('/payments', { method: 'POST', body: JSON.stringify({ customerId, paymentDate, amountPaise: receiptPaise,
      paymentMethod: method, referenceNumber: reference || undefined, notes, allocations: normalized }) }), 'Payment receipt recorded. Invoice balances have been recalculated.');
    setReference(''); setNotes(''); setStatement(null);
  };
  const openStatement = async (id: string) => {
    setError(''); setStatement(null);
    try { setStatement(await apiRequest<any>(`/payments/customers/${id}/statement`)); }
    catch (e) { setError(errorText(e)); }
  };
  const ageTotals = (['0-30', '31-60', '61-90', '90+'] as const).map(bucket => ({ bucket, amount: receivables.filter(r => r.ageingBucket === bucket).reduce((sum, r) => sum + Number(r.outstandingPaise), 0) }));

  return <div className="space-y-4">
    <Feedback error={error} success={success}/>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
      <Stat l="Open invoices" v={receivables.length}/>
      <Stat l="Total outstanding" v={inr(receivables.reduce((sum, r) => sum + Number(r.outstandingPaise), 0))}/>
      {ageTotals.map(row => <Stat key={row.bucket} l={`${row.bucket} days`} v={inr(row.amount)}/>)}
    </div>
    {canCreate && <Card title="Record customer payment">
      <p className="mb-3 text-sm text-steel">A payment receipt is immutable. Allocate it to one or more open invoices; any unallocated amount remains visible and does not reduce invoice outstanding.</p>
      <form onSubmit={submit} className="space-y-4">
        <div className="grid gap-3 md:grid-cols-3">
          <Select label="Customer" value={customerId} onChange={e => setCustomerId(e.target.value)}>
            {customers.map(c => <option key={c.id} value={c.id}>{c.name} · {c.state}</option>)}
          </Select>
          <Input label="Receipt amount (₹)" type="number" min="0.01" step="0.01" value={amount} onChange={e => setAmount(e.target.value)} required/>
          <Input label="Payment date" type="date" value={paymentDate} onChange={e => setPaymentDate(e.target.value)} required/>
          <Select label="Payment method" value={method} onChange={e => setMethod(e.target.value)}>
            <option value="cash">Cash</option><option value="bank_transfer">Bank transfer</option><option value="upi">UPI</option><option value="cheque">Cheque</option><option value="card">Card</option><option value="other">Other</option>
          </Select>
          <Input label="Reference number" value={reference} onChange={e => setReference(e.target.value)} placeholder="UTR / cheque / transaction ID"/>
          <Input label="Notes" value={notes} onChange={e => setNotes(e.target.value)} placeholder="Optional note"/>
        </div>
        <div className="space-y-2">
          <div className="flex items-center justify-between"><h3 className="font-semibold">Invoice allocations</h3><Button type="button" v="ghost" onClick={() => setAllocations(old => [...old, { invoiceId: customerInvoices[0]?.invoiceId ?? '', amount: '' }])}>Add allocation</Button></div>
          {allocations.map((line, index) => <div key={index} className="grid items-end gap-2 md:grid-cols-[2fr_1fr_auto]">
            <Select label={`Invoice ${index + 1}`} value={line.invoiceId} onChange={e => setAllocations(old => old.map((x, i) => i === index ? { ...x, invoiceId: e.target.value } : x))}>
              <option value="">Unallocated</option>{customerInvoices.map(inv => <option key={inv.invoiceId} value={inv.invoiceId}>{inv.invoiceNumber} · due {inr(Number(inv.outstandingPaise))}</option>)}
            </Select>
            <Input label="Allocated amount (₹)" type="number" min="0" step="0.01" value={line.amount} onChange={e => setAllocations(old => old.map((x, i) => i === index ? { ...x, amount: e.target.value } : x))}/>
            <Button type="button" v="ghost" disabled={allocations.length === 1} onClick={() => setAllocations(old => old.filter((_, i) => i !== index))}>Remove</Button>
          </div>)}
        </div>
        <div className="rounded-md bg-paper p-3 text-sm">
          <div className="flex justify-between"><span>Receipt amount</span><b>{inr(receiptPaise)}</b></div>
          <div className="flex justify-between"><span>Allocated</span><b>{inr(allocatedPaise)}</b></div>
          <div className="flex justify-between"><span>Unapplied</span><b>{inr(receiptPaise - allocatedPaise)}</b></div>
        </div>
        <Button v="primary" type="submit" disabled={busy || !customerId || !Number.isSafeInteger(receiptPaise) || receiptPaise <= 0 || allocatedPaise > receiptPaise || allocations.some(a => a.amount !== '' && (!Number.isFinite(Number(a.amount)) || Number(a.amount) < 0))}>Record receipt</Button>
      </form>
    </Card>}
    <Card title="Invoice receivables and ageing" right={<Button v="ghost" onClick={() => void reload()}>Refresh</Button>}>
      <p className="mb-3 text-xs text-steel">Ageing policy: current date minus invoice date. Configure due dates/credit terms later when the business supplies them.</p>
      <Table head={['Invoice','Customer','Invoice date','Total','Paid','Outstanding','Age','Bucket','Statement']} rows={receivables.map(r => [
        <b>{r.invoiceNumber}</b>,r.customerName,String(r.invoiceDate).slice(0,10),inr(Number(r.totalPaise)),inr(Number(r.paidPaise)),<b>{inr(Number(r.outstandingPaise))}</b>,`${r.ageDays} days`,<Badge t={r.ageingBucket==='90+'?'bad':r.ageingBucket==='61-90'?'warn':'info'}>{r.ageingBucket}</Badge>,<Button v="ghost" onClick={() => void openStatement(r.customerId)}>Open</Button>
      ])}/>
    </Card>
    {statement && <Card title={`Customer statement — ${statement.customer.name}`} right={<Button v="ghost" onClick={() => setStatement(null)}>Close</Button>}>
      <Table head={['Date','Type','Reference','Debit','Credit','Running balance']} rows={statement.entries.map((row:any) => [String(row.entryDate).slice(0,10),row.type,row.reference,inr(Number(row.debit_paise)),inr(Number(row.credit_paise)),inr(Number(row.balance_paise))])}/>
    </Card>}
    <Card title="Payment receipt register">
      <Table head={['Receipt','Date','Customer','Method','Amount','Allocated','Unapplied','Status','Actions']} rows={payments.map(p => [
        <b>{p.paymentNumber}</b>,String(p.paymentDate).slice(0,10),p.customerName,p.paymentMethod,inr(Number(p.amountPaise)),inr(Number(p.allocatedPaise)),inr(Number(p.amountPaise)-Number(p.allocatedPaise)),
        p.reversalReason?<Badge t="bad">Reversed</Badge>:<Badge t="ok">Active</Badge>,
        canReverse&&!p.reversalReason?<div className="flex min-w-44 gap-1"><Input label="Reversal reason" value={reversalReasons[p.id]??''} onChange={e=>setReversalReasons(old=>({...old,[p.id]:e.target.value}))}/><Button v="ghost" disabled={busy||(reversalReasons[p.id]??'').trim().length<3} onClick={()=>void action(()=>apiRequest(`/payments/${p.id}/reverse`,{method:'POST',body:JSON.stringify({reason:reversalReasons[p.id]})}),`${p.paymentNumber} reversed. Outstanding balances were restored.`)}>Reverse</Button></div>:'—'
      ])}/>
    </Card>
    {loading && <p className="text-sm text-steel">Loading payment records…</p>}
  </div>;
}

export function CostingWorkspace() {
  const { can } = useAuth();
  const [runs, setRuns] = useState<any[]>([]); const [costs, setCosts] = useState<any[]>([]); const [selectedRun, setSelectedRun] = useState('');
  const [overheads, setOverheads] = useState<Array<{code:string;description:string;amount:string}>>([
    {code:'labour',description:'Labour',amount:'1200'},{code:'gas_power',description:'Gas and power',amount:'600'},
  ]);
  const [detail, setDetail] = useState<any|null>(null); const [loading, setLoading] = useState(true); const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [success, setSuccess] = useState('');
  const canManage=can('costing:manage');
  const load=async()=>{setLoading(true);setError('');try{const [r,c]=await Promise.all([apiRequest<{runs:any[]}>('/production/runs'),apiRequest<{costs:any[]}>('/costing/runs')]);setRuns(r.runs);setCosts(c.costs);setSelectedRun(old=>old||r.runs.find(x=>x.status==='posted'&&!c.costs.some(y=>y.productionRunId===x.id))?.id||'');}catch(e){setError(errorText(e));}finally{setLoading(false);}};
  useEffect(()=>{void load();},[]);
  const selected = runs.find(r=>r.id===selectedRun);
  const action=async(fn:()=>Promise<any>,message:string)=>{setBusy(true);setError('');setSuccess('');try{const result=await fn();setSuccess(message);await load();return result;}catch(e){setError(errorText(e));return null;}finally{setBusy(false);}};
  const calculate=async(event:FormEvent)=>{event.preventDefault();const body={overheads:overheads.map(o=>({code:o.code,description:o.description,amountPaise:toPaise(o.amount)}))};
    await action(()=>apiRequest(`/costing/runs/${selectedRun}/calculate`,{method:'POST',body:JSON.stringify(body)}),'Cost snapshot calculated and saved. The snapshot is immutable.');};
  const openDetail=async(runId:string)=>{setError('');try{setDetail((await apiRequest<{cost:any}>(`/costing/runs/${runId}`)).cost);}catch(e){setError(errorText(e));}};
  return <div className="space-y-4">
    <Feedback error={error} success={success}/>
    <div className="grid gap-3 sm:grid-cols-3"><Stat l="Posted production runs" v={runs.filter(r=>r.status==='posted').length}/><Stat l="Cost snapshots" v={costs.length}/><Stat l="Runs awaiting costing" v={runs.filter(r=>r.status==='posted'&&!costs.some(c=>c.productionRunId===r.id)).length}/></div>
    {canManage&&<Card title="Calculate production run cost">
      <p className="mb-3 text-sm text-steel">ForgeIQ reads the factory's configured valuation method and values each consumed inventory item using its ledger history as of the run's posting time. Overheads are entered in rupees and stored as integer paise. A cost snapshot can be created only once.</p>
      <form onSubmit={calculate} className="space-y-3">
        <Select label="Posted production run" value={selectedRun} onChange={e=>setSelectedRun(e.target.value)}><option value="">Choose a posted run…</option>{runs.filter(r=>r.status==='posted'&&!costs.some(c=>c.productionRunId===r.id)).map(r=><option key={r.id} value={r.id}>{r.runNumber} · {r.productName} · good output {r.goodOutput}</option>)}</Select>
        {selected&&<p className="text-xs text-steel">{selected.runNumber}: {selected.goodOutput} good output from expected {selected.expectedOutput}. The active costing method is loaded by the API from Factory Settings.</p>}
        <div className="space-y-2"><div className="flex items-center justify-between"><h3 className="font-semibold">Overhead allocations</h3><Button type="button" v="ghost" onClick={()=>setOverheads(old=>[...old,{code:`overhead_${old.length+1}`,description:'Additional overhead',amount:'0'}])}>Add overhead</Button></div>
          {overheads.map((line,index)=><div key={index} className="grid gap-2 md:grid-cols-[1fr_2fr_1fr_auto]"><Input label="Code" value={line.code} onChange={e=>setOverheads(old=>old.map((x,i)=>i===index?{...x,code:e.target.value}:x))}/><Input label="Description" value={line.description} onChange={e=>setOverheads(old=>old.map((x,i)=>i===index?{...x,description:e.target.value}:x))}/><Input label="Amount (₹)" type="number" min="0" step="0.01" value={line.amount} onChange={e=>setOverheads(old=>old.map((x,i)=>i===index?{...x,amount:e.target.value}:x))}/><div className="flex items-end"><Button type="button" v="ghost" disabled={overheads.length===1} onClick={()=>setOverheads(old=>old.filter((_,i)=>i!==index))}>Remove</Button></div></div>)}
        </div>
        <Button v="primary" type="submit" disabled={busy||!selectedRun||overheads.some(o=>!o.code.trim()||!Number.isFinite(Number(o.amount))||Number(o.amount)<0)}>Calculate and snapshot</Button>
      </form>
    </Card>}
    <Card title="Production cost register" right={<Button v="ghost" onClick={()=>void load()}>Refresh</Button>}>
      <Table head={['Run','Product','Method','Material','Packaging','Overheads','Total cost','Cost / good unit','Margin / unit','Details']} rows={costs.map(c=>[
        <b>{c.runNumber}</b>,c.productName,c.valuationMethod,inr(Number(c.materialCostPaise)),inr(Number(c.packagingCostPaise)),inr(Number(c.overheadCostPaise)),<b>{inr(Number(c.totalCostPaise))}</b>,inr(Number(c.costPerOutputPaise)),
        inr(Number(c.sellingPricePaise)-Number(c.costPerOutputPaise)),<Button v="ghost" onClick={()=>void openDetail(c.productionRunId)}>Explain cost</Button>
      ])}/>
    </Card>
    {detail&&<Card title={`Cost evidence — ${detail.runNumber}`} right={<Button v="ghost" onClick={()=>setDetail(null)}>Close</Button>}>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><Stat l="Material cost" v={inr(Number(detail.materialCostPaise))}/><Stat l="Packaging" v={inr(Number(detail.packagingCostPaise))}/><Stat l="Overheads" v={inr(Number(detail.overheadCostPaise))}/><Stat l="Total" v={inr(Number(detail.totalCostPaise))}/></div>
      <p className="my-3 text-sm text-steel">Valuation method: <b>{detail.valuationMethod}</b>. Unit cost: <b>{inr(Number(detail.costPerOutputPaise))}</b>. Selling price reference (GST excluded): <b>{inr(Number(detail.sellingPricePaise))}</b>.</p>
      <Table head={['Kind','Component / overhead','Quantity (base)','Rate / base unit','Cost','Valuation evidence']} rows={(detail.lines??[]).map((line:any)=>[line.kind,line.description,line.quantity??'—',line.unitRatePaise==null?'—':inr(Number(line.unitRatePaise)),inr(Number(line.amountPaise)),line.evidence?JSON.stringify(line.evidence):'—'])}/>
    </Card>}
    {!canManage&&<p className="text-xs text-steel">You have read-only access to immutable cost snapshots. Only users with costing:manage can calculate new snapshots.</p>}
    {loading&&<p className="text-sm text-steel">Loading costing records…</p>}
  </div>;
}
