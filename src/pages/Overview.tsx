import {useApp} from '../lib/store';import {Card,Stat,Table,Badge,Button,Input} from '../components/ui';import {ITEMS,benchmark,checks,seed} from '../lib/domain';import {inr} from '../lib/utils';import {useEffect,useState} from 'react';import {useAuth} from '../lib/auth';import {apiRequest} from '../lib/api';
export function Overview(){
 const {can}=useAuth();
 const [summary,setSummary]=useState<any|null>(null);const [loading,setLoading]=useState(true);const [error,setError]=useState('');
 const load=async()=>{setLoading(true);setError('');try{setSummary(await apiRequest<any>('/reports/summary'));}catch(e){setError(e instanceof Error?e.message:'Unable to load dashboard data.');}finally{setLoading(false);}};
 useEffect(()=>{void load();},[]);
 const canInventory=can('inventory:read'),canBilling=can('billing:read'),canProduction=can('production:read'),canSeeOrders=can('orders:read:any')||can('orders:read:own');
 const stockItems=summary?.stockItems??[];const finishedGoods=stockItems.filter((x:any)=>x.itemType==='finished_good').reduce((sum:number,x:any)=>sum+Number(x.available),0);
 return <div className="space-y-4">
  {error&&<div role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</div>}
  <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
   {canInventory&&<Stat l="Finished goods available" v={`${finishedGoods.toLocaleString()} units`} sub={`${summary?.stock?.trackedItems??0} tracked inventory items`}/>}
   {canProduction&&<Stat l="Open production exceptions" v={summary?.exceptions?.openExceptions??'—'} sub="requiring investigation or review"/>}
   {canBilling&&<Stat l="Receivables outstanding" v={summary?.receivables?inr(Number(summary.receivables.outstandingPaise)):'—'}/>}
   {canSeeOrders&&<Stat l={can('orders:read:any')?'Orders awaiting action':'My open orders'} v={summary?.orders?.openOrders??'—'} sub={`${summary?.orders?.totalOrders??0} total orders in scope`}/>}
   {canBilling&&<Stat l="Sales — issued invoices" v={summary?.sales?inr(Number(summary.sales.salesPaise)):'—'} sub={`${summary?.sales?.invoiceCount??0} issued invoices`}/>}
   {canBilling&&<Stat l="Collections recorded" v={summary?.collections?inr(Number(summary.collections.collectionsPaise)):'—'}/>}
   {canInventory&&<Stat l="Low-stock items" v={summary?.stock?.lowStockCount??'—'} sub="based on configured reorder levels"/>}
  </div>
  {canInventory&&<Card title="Stock on hand" right={<Button v="ghost" onClick={()=>void load()}>Refresh</Button>}><Table head={['Item','Type','On hand','Reserved','Available','Reorder level','Status']} rows={stockItems.map((item:any)=>[
    <span><b>{item.name}</b><span className="block text-xs text-steel">{item.code}</span></span>,item.itemType,String(item.onHand)+' '+item.baseUnitCode,String(item.reserved),<b>{String(item.available)+' '+item.baseUnitCode}</b>,String(item.reorderLevel),Number(item.available)<=Number(item.reorderLevel)?<Badge t="warn">Low stock</Badge>:<Badge t="ok">OK</Badge>
  ])}/></Card>}
  {canProduction&&<Card title="Production exception status"><p className="text-sm text-steel">{summary?.exceptions?.openExceptions??0} exception(s) are currently open or under review. Open Production Intelligence to inspect source runs, variance evidence and investigation history.</p></Card>}
  {loading&&<p className="text-sm text-steel">Loading dashboard from ForgeIQ services…</p>}
 </div>;
}
export function Benchmark(){const {replace,s}=useApp();const [c,setC]=useState<ReturnType<typeof checks>|null>(null);
 const go=()=>{const b=benchmark();setC(checks(b));return b};
 return <div className="space-y-4"><Card title="Mandatory NIT scenario" right={<div className="flex gap-2"><Button onClick={go}>Run benchmark</Button><Button v="primary" onClick={()=>replace(go())}>Run and load into app</Button><Button v="ghost" onClick={()=>{replace(seed());setC(null)}}>Reset to opening stock</Button></div>}>
  <p className="text-sm text-steel">Runs purchase → production → Retailer A order, invoice and dispatch → Distributor B order → payment → overheads through the same domain functions the screens use. Values below are calculated, not hard-coded.</p></Card>
  {c&&<Card title="Assertions"><Table head={['Check','Expected','Calculated','Result']} rows={c.map(([n,e,a])=>[n,e,Math.round(a*100)/100,Math.abs(e-a)<0.005?<Badge t="ok">Pass</Badge>:<Badge t="bad">Fail</Badge>])}/></Card>}
  <Card title="Known benchmark inconsistency"><p className="text-sm">9 cartons hold 180 packets but 188 were produced. ForgeIQ keeps the supplied input and raises a visible “Packaging capacity” exception instead of changing the data.</p></Card></div>}
export function SettingsPage(){
 const {s,run,can,role}=useApp();
 const [t,setT]=useState(String(s.tol));
 const [levels,setLevels]=useState<Record<string,string>>(()=>Object.fromEntries(Object.entries(s.reorder).map(([k,v])=>[k,String(v)])));
 const save=()=>run(x=>{
  const tolerance=Number(t);
  if(t.trim()===''||!Number.isFinite(tolerance)||tolerance<0)throw new Error('Variance tolerance must be a non-negative number');
  const reorder=Object.fromEntries(Object.entries(levels).map(([k,v])=>{
   const value=Number(v);
   if(v.trim()===''||!Number.isFinite(value)||value<0)throw new Error(`Reorder level for ${ITEMS[k]?.n??k} must be non-negative`);
   return [k,value];
  }));
  return {...x,tol:tolerance,reorder,audit:[...x.audit,{n:x.audit.length+1,by:role,act:'Updated factory settings',ref:'SETTINGS'}]};
 });
 return <div className="space-y-4">
  <Card title="Factory configuration"><div className="max-w-md space-y-3">
   <Input label="Production variance tolerance (%)" type="number" min="0" step="0.1" value={t} onChange={e=>setT(e.target.value)} disabled={!can('settings')}/>
   <div className="border-t border-ink/10 pt-3"><h3 className="mb-2 text-sm font-semibold">Low-stock reorder levels</h3><p className="mb-3 text-xs text-steel">The Overview marks an item as low stock when its balance falls below this level.</p>
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{Object.entries(s.reorder).map(([k,v])=><Input key={k} label={`${ITEMS[k].n} (${ITEMS[k].u})`} type="number" min="0" step="any" value={levels[k]??String(v)} onChange={e=>setLevels(old=>({...old,[k]:e.target.value}))} disabled={!can('settings')}/>)}</div>
   </div>
   <Button disabled={!can('settings')} onClick={save}>Save factory settings</Button>
   <p className="text-xs text-steel">New runs use the current variance tolerance; posted runs retain their original tolerance snapshot. GST benchmark: 5% (2.5% CGST + 2.5% SGST in Tamil Nadu, 5% IGST otherwise). These are simulated invoices, not government filings. Valuation: weighted average.</p>
  </div></Card>
 </div>;
}
