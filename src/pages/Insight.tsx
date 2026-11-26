import { useEffect, useMemo, useState } from 'react';
import { Badge, Button, Card, Input, Select, Stat, Table } from '../components/ui';
import { apiRequest } from '../lib/api';
import { useAuth } from '../lib/auth';
import { csv, inr } from '../lib/utils';

const errorText = (error: unknown) => error instanceof Error ? error.message : 'An unexpected error occurred.';
const today = () => { const now = new Date(); return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const monthStart = () => `${today().slice(0, 7)}-01`;
const REPORTS = [
  { key:'sales', label:'Sales register', columns:[['orderNumber','Order'],['date','Submitted'],['customerName','Customer'],['salesmanName','Salesman'],['quantity','Quantity'],['taxablePaise','Subtotal'],['status','Status']] },
  { key:'gst', label:'GST outward summary', columns:[['invoiceNumber','Invoice'],['date','Date'],['customerName','Customer'],['taxablePaise','Taxable'],['cgstPaise','CGST'],['sgstPaise','SGST'],['igstPaise','IGST'],['totalPaise','Total'],['status','Status'],['creditNoteNumber','Credit note']] },
  { key:'purchases', label:'Purchase register', columns:[['purchaseNumber','Purchase'],['date','Date'],['supplierName','Supplier'],['supplierInvoiceNumber','Supplier invoice'],['subtotalPaise','Subtotal'],['status','Status']] },
  { key:'stock', label:'Stock summary', columns:[['code','Code'],['name','Item'],['itemType','Type'],['onHand','On hand'],['reserved','Reserved'],['available','Available'],['reorderLevel','Reorder level']] },
  { key:'production', label:'Production', columns:[['runNumber','Run'],['productName','Product'],['postedAt','Posted'],['expectedOutput','Expected'],['goodOutput','Good output'],['yieldVariancePct','Yield variance %'],['exceptionCount','Exceptions'],['status','Status']] },
  { key:'costing', label:'Production costing', columns:[['runNumber','Run'],['productName','Product'],['valuationMethod','Method'],['materialCostPaise','Material'],['packagingCostPaise','Packaging'],['overheadCostPaise','Overheads'],['totalCostPaise','Total'],['costPerOutputPaise','Cost / unit']] },
  { key:'collections', label:'Collections', columns:[['paymentNumber','Receipt'],['date','Date'],['customerName','Customer'],['method','Method'],['amountPaise','Receipt'],['allocatedPaise','Allocated'],['unappliedPaise','Unapplied'],['reversed','Reversed']] },
  { key:'receivables', label:'Receivables & ageing', columns:[['invoiceNumber','Invoice'],['date','Invoice date'],['customerName','Customer'],['totalPaise','Invoice total'],['paidPaise','Paid'],['outstandingPaise','Outstanding'],['ageDays','Age (days)'],['ageingBucket','Bucket']] },
] as const;

function dateQuery(from: string, to: string) {
  const params = new URLSearchParams(); if (from) params.set('from', from); if (to) params.set('to', to);
  return params.toString() ? `?${params.toString()}` : '';
}
function cellValue(key: string, value: any) {
  if (value === null || value === undefined || value === '') return '—';
  if (key.toLowerCase().includes('paise')) return inr(Number(value));
  if (key.toLowerCase().includes('date') || key === 'postedAt') return String(value).slice(0, 10);
  if (key === 'status' || key === 'ageingBucket') return <Badge t={value==='issued'||value==='posted'||value==='matched'||value==='0-30'?'ok':value==='variance'||value==='90+'||value==='reversed'?'warn':'info'}>{String(value)}</Badge>;
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

export function Reports() {
  const { can } = useAuth();
  const initialType = can('billing:read') ? 'sales' : can('inventory:read') ? 'stock' : 'production';
  const [type,setType] = useState<string>(initialType);
  const availableReports = REPORTS.filter((report) => {
    if (report.key === 'sales' || report.key === 'gst' || report.key === 'collections' || report.key === 'receivables') return can('billing:read');
    if (report.key === 'purchases') return can('purchases:read');
    if (report.key === 'stock') return can('inventory:read');
    if (report.key === 'production') return can('production:read');
    if (report.key === 'costing') return can('costing:read');
    return false;
  });
  const [from,setFrom] = useState(monthStart()); const [to,setTo] = useState(today());
  const [report,setReport] = useState<any>({rows:[]}); const [summary,setSummary] = useState<any|null>(null);
  const [loading,setLoading] = useState(true); const [error,setError] = useState('');
  const active = availableReports.find(r=>r.key===type) ?? availableReports[0] ?? REPORTS[0];
  useEffect(() => { if (availableReports.length && !availableReports.some((r) => r.key === type)) setType(availableReports[0].key); }, [type, availableReports.map((r) => r.key).join('|')]);
  const load = async () => {
    setLoading(true);setError('');
    try {
      const [r,s] = await Promise.all([apiRequest<any>(`/reports/${type}${dateQuery(from,to)}`),apiRequest<any>(`/reports/summary${dateQuery(from,to)}`)]);
      setReport(r);setSummary(s);
    } catch(e) { setError(errorText(e)); } finally { setLoading(false); }
  };
  useEffect(()=>{void load();},[type,from,to]);
  const exportRows = useMemo(()=>[
    active.columns.map(c=>`${c[1]}${String(c[0]).toLowerCase().includes('paise') ? ' (integer paise)' : ''}`),
    ...(report.rows??[]).map((row:any)=>active.columns.map(c=>{
      const v=row[c[0]];return v===null||v===undefined?'':typeof v==='object'?JSON.stringify(v):String(v);
    }))
  ],[active,report]);
  const displayRows = (report.rows??[]).map((row:any)=>active.columns.map(c=>cellValue(c[0],row[c[0]])));
  return <div className="space-y-4">
    {error&&<div role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</div>}
    {summary&&<div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
      {summary.stock&&<Stat l="Low-stock items" v={summary.stock.lowStockCount}/>}
      {summary.sales&&<><Stat l="Invoices in period" v={summary.sales.invoiceCount}/><Stat l="Invoiced sales" v={inr(Number(summary.sales.salesPaise))}/></>}
      {summary.collections&&<Stat l="Collections in period" v={inr(Number(summary.collections.collectionsPaise))}/>}
      {summary.receivables&&<Stat l="Current receivables" v={inr(Number(summary.receivables.outstandingPaise))}/>}
      {summary.exceptions&&<Stat l="Open production exceptions" v={summary.exceptions.openExceptions}/>}
    </div>}
    <Card title="Reports from posted business records" right={<Button v="ghost" onClick={()=>csv(`forgeiq-${type}`,exportRows)}>Export CSV</Button>}>
      <div className="mb-4 grid gap-3 md:grid-cols-[1fr_1fr_2fr]">
        <Input label="From date" type="date" value={from} onChange={e=>setFrom(e.target.value)}/>
        <Input label="To date" type="date" value={to} onChange={e=>setTo(e.target.value)}/>
        <div className="flex items-end"><Button v="ghost" onClick={()=>{setFrom('');setTo('');}}>Clear date filter</Button><Button className="ml-2" onClick={()=>void load()}>Refresh report</Button></div>
      </div>
      <div className="mb-4 flex flex-wrap gap-2">{availableReports.map(r=><Button key={r.key} v={type===r.key?'primary':'ghost'} onClick={()=>setType(r.key)}>{r.label}</Button>)}</div>
      <p className="mb-2 text-xs text-steel">{report.dateBasis??'Filtered by the selected date range.'} The reports are calculated from persisted API records, not the old in-memory prototype.</p>
      {loading?<p className="text-sm text-steel">Loading report…</p>:<Table head={active.columns.map(c=>c[1] as string)} rows={displayRows}/>}
      {type==='stock'&&<div className="mt-5"><h3 className="mb-2 font-semibold">Stock movement history</h3><Table head={['Date','Item','Movement','Quantity','Source','Source ID']} rows={(report.movements??[]).map((m:any)=>[String(m.date).replace('T',' ').slice(0,19),m.itemName,m.type,`${Number(m.quantity)} ${m.unit}`,m.sourceType,m.sourceId])}/></div>}
      {type==='purchases'&&<div className="mt-5"><h3 className="mb-2 font-semibold">Receipt and line details</h3><p className="text-xs text-steel">Each purchase document is shown with its stored order and received quantities. Posted purchases are the only ones that affect stock.</p></div>}
    </Card>
    {!can('reports:read')&&<p className="text-xs text-steel">Your account does not have report access.</p>}
  </div>;
}

export function ProductionIntelligence() {
  const { can } = useAuth();
  const [summary,setSummary]=useState<any>({byStatus:[],byType:[],recentRuns:[]});const [exceptions,setExceptions]=useState<any[]>([]);
  const [comments,setComments]=useState<Record<string,string>>({});const [codes,setCodes]=useState<Record<string,string>>({});const [followups,setFollowups]=useState<Record<string,string>>({});
  const [loading,setLoading]=useState(true);const [busy,setBusy]=useState(false);const [error,setError]=useState('');const [success,setSuccess]=useState('');
  const investigate=can('production:investigate');const review=can('production:review');
  const load=async()=>{setLoading(true);setError('');try{const [s,e]=await Promise.all([apiRequest<any>('/production-intelligence/summary'),apiRequest<{exceptions:any[]}>('/production-intelligence/exceptions')]);setSummary(s);setExceptions(e.exceptions);}catch(err){setError(errorText(err));}finally{setLoading(false);}};
  useEffect(()=>{void load();},[]);
  const transition=async(id:string,action:string)=>{setBusy(true);setError('');setSuccess('');try{await apiRequest(`/production-intelligence/exceptions/${id}/transitions`,{method:'POST',body:JSON.stringify({action,reason:comments[id]||undefined,reasonCode:codes[id]||undefined,followUpAction:followups[id]||undefined})});setSuccess(`Exception moved to ${action.replace('_',' ')}.`);await load();}catch(err){setError(errorText(err));}finally{setBusy(false);}};
  return <div className="space-y-4">
    {error&&<div role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</div>}{success&&<div role="status" className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{success}</div>}
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5"><Stat l="Open" v={summary.byStatus?.find((x:any)=>x.status==='open')?.count??0}/><Stat l="Under review" v={summary.byStatus?.find((x:any)=>x.status==='under_review')?.count??0}/><Stat l="Explained" v={summary.byStatus?.find((x:any)=>x.status==='explained')?.count??0}/><Stat l="Acknowledged" v={summary.byStatus?.find((x:any)=>x.status==='acknowledged')?.count??0}/><Stat l="Closed" v={summary.byStatus?.find((x:any)=>x.status==='closed')?.count??0}/></div>
    <Card title="Exception lifecycle and investigation" right={<Button v="ghost" onClick={()=>void load()}>Refresh</Button>}>
      <p className="mb-3 text-sm text-steel">ForgeIQ records verified planned-versus-actual figures first. A reason entered by a supervisor is stored as an investigation statement, not automatically treated as proven cause. Each lifecycle transition is appended to the exception history.</p>
      {loading?<p className="text-sm text-steel">Loading exceptions…</p>:<div className="space-y-3">{exceptions.length===0?<p className="text-sm text-steel">No production exceptions have been recorded yet.</p>:exceptions.map((x:any)=><div key={x.id} className="rounded-lg border border-ink/10 p-3">
        <div className="flex flex-wrap items-start justify-between gap-2"><div><div className="font-semibold">{x.runNumber} · {x.productName}</div><div className="text-sm text-steel">{x.type} · expected {x.expected} · actual {x.actual} · variance {x.variancePct==null?'—':`${Number(x.variancePct).toFixed(2)}%`}</div></div><div className="flex gap-2"><Badge t={x.severity==='critical'?'bad':x.severity==='warning'?'warn':'info'}>{x.severity}</Badge><Badge t={x.status==='closed'?'ok':x.status==='open'?'warn':'info'}>{x.status}</Badge></div></div>
        {x.reason&&<p className="mt-2 text-sm"><b>Investigation:</b> {x.reason}</p>}{x.reasonCode&&<p className="text-xs text-steel">Reason code: {x.reasonCode}</p>}{x.followUpAction&&<p className="text-sm"><b>Follow-up:</b> {x.followUpAction}</p>}
        <div className="mt-3 grid gap-2 md:grid-cols-3"><Input label="Reason code" value={codes[x.id]??x.reasonCode??''} onChange={e=>setCodes(old=>({...old,[x.id]:e.target.value}))} placeholder="measurement / waste / process"/><Input label="Supervisor explanation / review note" value={comments[x.id]??''} onChange={e=>setComments(old=>({...old,[x.id]:e.target.value}))} placeholder="Record the evidence or explanation"/><Input label="Follow-up action" value={followups[x.id]??x.followUpAction??''} onChange={e=>setFollowups(old=>({...old,[x.id]:e.target.value}))} placeholder="Optional next action"/></div>
        <div className="mt-3 flex flex-wrap gap-2">{investigate&&x.status==='open'&&<Button disabled={busy} onClick={()=>void transition(x.id,'start_review')}>Start review</Button>}{investigate&&['open','under_review'].includes(x.status)&&<Button v="primary" disabled={busy||(comments[x.id]??'').trim().length<3} onClick={()=>void transition(x.id,'explain')}>Save explanation</Button>}{review&&x.status==='explained'&&<Button v="primary" disabled={busy} onClick={()=>void transition(x.id,'acknowledge')}>Owner acknowledge</Button>}{review&&x.status==='acknowledged'&&<Button v="primary" disabled={busy} onClick={()=>void transition(x.id,'close')}>Close case</Button>}</div>
        {x.history?.length>0&&<div className="mt-3 border-t border-ink/10 pt-2"><div className="mb-1 text-xs font-semibold text-steel">History</div><Table head={['Date','Transition','Actor','Comment']} rows={x.history.map((h:any)=>[new Date(h.createdAt).toLocaleString(),`${h.fromStatus??'new'} → ${h.toStatus}`,h.actorName??'System',h.comment])}/></div>}
      </div>)}</div>}
    </Card>
    <Card title="Variance patterns by exception type"><Table head={['Exception type','Occurrences','Average absolute variance']} rows={(summary.byType??[]).map((x:any)=>[x.type,x.count,x.avgAbsoluteVariancePct==null?'—':`${x.avgAbsoluteVariancePct}%`])}/></Card>
    <Card title="Recent posted runs"><Table head={['Run','Product','Posted','Expected','Good output','Yield variance','Exceptions']} rows={(summary.recentRuns??[]).map((r:any)=>[r.runNumber,r.productName,r.postedAt?new Date(r.postedAt).toLocaleString():'—',r.expectedOutput,r.goodOutput,`${r.yieldVariancePct}%`,r.exceptionCount])}/></Card>
  </div>;
}

export function Audit() {
  const { can }=useAuth();
  const [runs,setRuns]=useState<any[]>([]);const [events,setEvents]=useState<any[]>([]);const [selected,setSelected]=useState<any|null>(null);
  const [from,setFrom]=useState(monthStart());const [to,setTo]=useState(today());const [loading,setLoading]=useState(true);const [busy,setBusy]=useState(false);const [error,setError]=useState('');const [success,setSuccess]=useState('');
  const canReconcile=can('audit:reconcile');
  const load=async()=>{setLoading(true);setError('');try{const [r,e]=await Promise.all([apiRequest<{runs:any[]}>('/reconciliations/runs'),apiRequest<{events:any[]}>('/audit-events')]);setRuns(r.runs);setEvents(e.events);}catch(err){setError(errorText(err));}finally{setLoading(false);}};
  useEffect(()=>{void load();},[]);
  const generate=async()=>{setBusy(true);setError('');setSuccess('');try{const result=await apiRequest<{run:any}>('/reconciliations/runs',{method:'POST',body:JSON.stringify({periodFrom:from||undefined,periodTo:to||undefined})});setSelected(result.run);setSuccess(`${result.run.runNumber} generated with ${result.run.summary?.varianceLines??0} variance(s).`);await load();}catch(err){setError(errorText(err));}finally{setBusy(false);}};
  const openRun=async(id:string)=>{setError('');try{setSelected((await apiRequest<{run:any}>(`/reconciliations/runs/${id}`)).run);}catch(err){setError(errorText(err));}};
  return <div className="space-y-4">
    {error&&<div role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</div>}{success&&<div role="status" className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{success}</div>}
    <Card title="Reconciliation runs" right={<Button v="ghost" onClick={()=>void load()}>Refresh</Button>}>
      <p className="mb-3 text-sm text-steel">Reconciliation compares source documents to their posted ledger effects. It does not rewrite or silently correct any source record. A variance remains visible for follow-up.</p>
      {canReconcile&&<div className="mb-4 grid gap-3 md:grid-cols-[1fr_1fr_auto]"><Input label="Period from" type="date" value={from} onChange={e=>setFrom(e.target.value)}/><Input label="Period to" type="date" value={to} onChange={e=>setTo(e.target.value)}/><div className="flex items-end"><Button v="primary" disabled={busy||Boolean(from&&to&&from>to)} onClick={()=>void generate()}>Run reconciliation</Button></div></div>}
      <Table head={['Run','Period','Status','Checks','Matched','Variances','Created','Details']} rows={runs.map(r=>[<b>{r.runNumber}</b>,`${r.periodFrom??'All'} – ${r.periodTo??'Current'}`,<Badge t={r.status==='completed'?'ok':'warn'}>{r.status}</Badge>,r.totalLines,r.matchedLines,r.varianceLines,new Date(r.createdAt).toLocaleString(),<Button v="ghost" onClick={()=>void openRun(r.id)}>Inspect</Button>])}/>
      {!canReconcile&&<p className="mt-2 text-xs text-steel">You have read-only access to reconciliation evidence.</p>}
    </Card>
    {selected&&<Card title={`Reconciliation evidence — ${selected.runNumber}`} right={<Button v="ghost" onClick={()=>setSelected(null)}>Close</Button>}>
      <div className="mb-3 grid gap-3 sm:grid-cols-3"><Stat l="Total checks" v={selected.totalLines??selected.summary?.generatedLines}/><Stat l="Matched" v={selected.matchedLines??selected.summary?.matchedLines}/><Stat l="Variances" v={selected.varianceLines??selected.summary?.varianceLines}/></div>
      <Table head={['Check','Source record','Expected','Actual','Difference','Unit','Status','Evidence']} rows={(selected.lines??[]).map((line:any)=>[line.checkType,`${line.subjectLabel} · ${line.subjectType}`,line.expected,line.actual,line.difference,line.unit,<Badge t={line.status==='matched'?'ok':'warn'}>{line.status}</Badge>,JSON.stringify(line.evidence)])}/>
    </Card>}
    <Card title="Security and business audit events"><Table head={['Timestamp','Actor','Action','Record','Metadata']} rows={events.map(e=>[new Date(e.createdAt).toLocaleString(),e.actorName??'System',e.action,`${e.targetType} · ${e.targetId??'—'}`,JSON.stringify(e.metadata)])}/></Card>
    {loading&&<p className="text-sm text-steel">Loading audit evidence…</p>}
  </div>;
}

export function Assistant() {
  const { can } = useAuth();
  const [summary,setSummary]=useState<any|null>(null);const [receivables,setReceivables]=useState<any[]>([]);const [loading,setLoading]=useState(true);const [error,setError]=useState('');
  useEffect(()=>{
    const load = async () => {
      try {
        const production = await apiRequest<any>('/production-intelligence/summary');
        setSummary(production);
        if (can('billing:read')) {
          const financial = await apiRequest<any>('/payments/receivables');
          setReceivables(financial.invoices ?? []);
        }
      } catch (e) { setError(errorText(e)); } finally { setLoading(false); }
    };
    void load();
  },[can]);
  return <div className="space-y-4">
    {error&&<div role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</div>}
    <Card title="ForgeIQ advisory intelligence"><Badge t="info">Deterministic advisory · no LLM writes</Badge><p className="mt-2 text-sm text-steel">This assistant currently summarizes records returned by allow-listed backend endpoints. It is not an LLM integration. It cannot change inventory, invoices, payments or approvals.</p></Card>
    {summary&&<Card title="Production findings"><Table head={['Exception','Occurrences','Average absolute variance']} rows={(summary.byType??[]).map((x:any)=>[x.type,x.count,x.avgAbsoluteVariancePct==null?'—':`${x.avgAbsoluteVariancePct}%`])}/><div className="mt-3 text-sm">{(summary.byStatus??[]).filter((x:any)=>['open','under_review'].includes(x.status)).reduce((sum:number,x:any)=>sum+x.count,0)} production exceptions still require review.</div></Card>}
    {can('billing:read') && <Card title="Customers with outstanding balances"><Table head={['Invoice','Customer','Outstanding','Age','Bucket']} rows={receivables.map((r:any)=>[r.invoiceNumber,r.customerName,inr(Number(r.outstandingPaise)),`${r.ageDays} days`,r.ageingBucket])}/></Card>}
    {loading&&<p className="text-sm text-steel">Loading approved business facts…</p>}
  </div>;
}
