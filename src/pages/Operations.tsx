import { useEffect, useState, type FormEvent } from 'react';
import { Badge, Button, Card, Input, Select, Stat, Table } from '../components/ui';
import { apiRequest } from '../lib/api';
import { useAuth } from '../lib/auth';
import { inr } from '../lib/utils';
import { cacheOrderOptions, flushOfflineOrders, getCachedOrderOptions, getOfflineOrders, queueOfflineOrder, requestBackgroundSync, updateOfflineOrder, type OfflineOrder } from '../lib/offline-orders';

type Unit={id:string;code:string;label:string;dimension:string;precision:number;isBase:boolean;isActive:boolean};
type Item={id:string;code:string;name:string;itemType:string;baseUnitId:string;baseUnitCode:string;onHand?:string;isActive?:boolean};
type Variant={id:string;code:string;name:string;inventoryItemId:string;packWeightG:number;sellingPricePaise:number;gstRateBps:number;isActive:boolean;familyName?:string};
type Catalog={items:Item[];productVariants:Variant[];productFamilies:Array<{id:string;code:string;name:string}>;customers:Array<{id:string;code:string;name:string;state:string;stateCode:string;isActive:boolean}>;suppliers:Array<{id:string;code:string;name:string;isActive:boolean}>};
const today=()=>{const d=new Date();const offset=d.getTimezoneOffset();return new Date(d.getTime()-offset*60_000).toISOString().slice(0,10);};
const errText=(e:unknown)=>e instanceof Error?e.message:'An unexpected error occurred.';
function Feedback({error,success}:{error:string;success:string}){return <>{error&&<div role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</div>}{success&&<div role="status" className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{success}</div>}</>;}
function Loading({value}:{value:boolean}){return value?<p className="text-sm text-steel">Loading records…</p>:null;}

// MODULE 06 — Inventory balances are derived from source-linked stock movements.
export function InventoryWorkspace(){
  const {can}=useAuth();
  const [items,setItems]=useState<any[]>([]);const [units,setUnits]=useState<Unit[]>([]);const [adjustments,setAdjustments]=useState<any[]>([]);
  const [selected,setSelected]=useState('');const [movements,setMovements]=useState<any[]>([]);
  const [countItem,setCountItem]=useState('');const [countUnit,setCountUnit]=useState('');const [countQty,setCountQty]=useState('');const [reason,setReason]=useState('');
  const [loading,setLoading]=useState(true);const [busy,setBusy]=useState(false);const [error,setError]=useState('');const [success,setSuccess]=useState('');
  const reload=async()=>{setLoading(true);setError('');try{const [summary,unitData,adjustmentData]=await Promise.all([
    apiRequest<{items:any[]}>('/inventory/summary'),apiRequest<{units:Unit[]}>('/units'),apiRequest<{adjustments:any[]}>('/inventory/adjustments')]);
    setItems(summary.items);setUnits(unitData.units);setAdjustments(adjustmentData.adjustments);
    setSelected(old=>old||summary.items[0]?.id||'');setCountItem(old=>old||summary.items[0]?.id||'');
    setCountUnit(old=>old||summary.items[0]?.baseUnitId||'');
  }catch(e){setError(errText(e));}finally{setLoading(false);}};
  useEffect(()=>{void reload();},[]);
  useEffect(()=>{if(!selected)return;void apiRequest<{movements:any[];item:any}>(`/inventory/${selected}/movements`).then(r=>setMovements(r.movements)).catch(e=>setError(errText(e)));},[selected,items.length]);
  const chosen=items.find(i=>i.id===countItem);const baseUnits=units.filter(u=>u.isActive&&(!chosen||u.dimension===units.find(x=>x.id===chosen.baseUnitId)?.dimension));
  const action=async(fn:()=>Promise<any>,message:string)=>{setBusy(true);setError('');setSuccess('');try{await fn();setSuccess(message);await reload();if(selected){const m=await apiRequest<{movements:any[]}>(`/inventory/${selected}/movements`);setMovements(m.movements);}}catch(e){setError(errText(e));}finally{setBusy(false);}};
  const submitCount=async(e:FormEvent)=>{e.preventDefault();await action(()=>apiRequest('/inventory/adjustments',{method:'POST',body:JSON.stringify({reason,lines:[{inventoryItemId:countItem,countedQuantity:Number(countQty),countedUnitId:countUnit}]})}),'Physical count saved as a draft adjustment. Stock has not changed.');setReason('');};
  return <div className="space-y-4">
    <Feedback error={error} success={success}/>
    <Loading value={loading}/>
    <div className="grid gap-3 sm:grid-cols-3"><Stat l="Inventory items" v={items.length}/><Stat l="Low-stock items" v={items.filter(i=>i.lowStock).length}/><Stat l="Items with reservations" v={items.filter(i=>Number(i.reserved)>0).length}/></div>
    <Card title="Stock on hand — ledger-derived balances" right={<Button v="ghost" onClick={()=>void reload()}>Refresh</Button>}>
      <Table head={['Item','Type','On hand','Reserved','Available','Reorder level','Status','Ledger']} rows={items.map(item=>[
        <span><b>{item.name}</b><span className="ml-2 text-xs text-steel">{item.code}</span></span>,item.itemType.replace('_',' '),`${Number(item.onHand).toLocaleString()} ${item.baseUnitCode}`,
        `${Number(item.reserved).toLocaleString()} ${item.baseUnitCode}`,<b>{`${Number(item.available).toLocaleString()} ${item.baseUnitCode}`}</b>,`${Number(item.reorderLevel).toLocaleString()} ${item.baseUnitCode}`,
        <Badge t={item.lowStock?'warn':'ok'}>{item.lowStock?'Reorder':'OK'}</Badge>,<Button v="ghost" onClick={()=>setSelected(item.id)}>View</Button>
      ])}/>
    </Card>
    <Card title={selected?`Movement ledger — ${items.find(i=>i.id===selected)?.name??''}`:'Movement ledger'}>
      <Table head={['Date','Type','Source','Quantity','Actor','Note']} rows={movements.map(m=>[
        new Date(m.createdAt).toLocaleString(),m.movementType,m.sourceType+' · '+m.sourceId,
        <span className={Number(m.quantity)<0?'text-red-700':'text-emerald-700'}>{Number(m.quantity)>0?'+':''}{Number(m.quantity)} {m.baseUnitCode}</span>,m.actorName??'System',m.note
      ])}/>
    </Card>
    {can('inventory:adjust')&&<Card title="Physical count and adjustment">
      <p className="mb-3 text-sm text-steel">Enter the physically counted quantity. ForgeIQ records the difference as a draft; stock changes only after you post it. Posting rechecks that stock did not move after the count began.</p>
      <form onSubmit={submitCount} className="grid gap-3 md:grid-cols-4">
        <Select label="Inventory item" value={countItem} onChange={e=>{setCountItem(e.target.value);setCountUnit(items.find(i=>i.id===e.target.value)?.baseUnitId??'');}}>{items.map(i=><option key={i.id} value={i.id}>{i.name}</option>)}</Select>
        <Input label="Physically counted quantity" type="number" min="0" step="any" value={countQty} onChange={e=>setCountQty(e.target.value)} required/>
        <Select label="Count unit" value={countUnit} onChange={e=>setCountUnit(e.target.value)}>{baseUnits.map(u=><option key={u.id} value={u.id}>{u.label} ({u.code})</option>)}</Select>
        <Input label="Reason" value={reason} onChange={e=>setReason(e.target.value)} required placeholder="Cycle count / damage / variance"/>
        <div className="md:col-span-4"><Button v="primary" type="submit" disabled={busy||!countItem||!countUnit||countQty===''||!reason.trim()}>Create count adjustment</Button></div>
      </form>
    </Card>}
    <Card title="Adjustment register"><Table head={['Adjustment','Created','Reason','Lines','Status','Action']} rows={adjustments.map(a=>[
      a.adjustmentNumber,new Date(a.createdAt).toLocaleString(),a.reason,a.lines.length,<Badge t={a.status==='posted'?'ok':'warn'}>{a.status}</Badge>,
      a.status==='draft'&&can('inventory:adjust')?<Button disabled={busy} onClick={()=>void action(()=>apiRequest(`/inventory/adjustments/${a.id}/post`,{method:'POST'}),`${a.adjustmentNumber} posted to the stock ledger.`)}>Post adjustment</Button>:'—'
    ])}/></Card>
  </div>;
}

interface BomComponent{itemId:string;quantity:string;unitId:string}
interface BomRow{id:string;code:string;name:string;productVariantId:string;variantName:string;activeVersionId:string|null;activeVersionNo:number|null;expectedGoodOutput:string|null;batchQuantity:string|null;components:Array<{id:string;itemId:string;itemCode:string;itemName:string;quantity:string;unitId:string;unitCode:string;componentType:string}>;versions:Array<{id:string;versionNo:number;status:string;expectedGoodOutput:string;batchQuantity:string;effectiveFrom:string|null;components:Array<{itemId:string;itemCode:string;itemName:string;quantity:string;unitCode:string;componentType:string}>}>}
// MODULE 07 — BOM versions are immutable after activation; changes create a new draft version.
export function BomWorkspace(){
  const {can}=useAuth();const canManage=can('bom:manage');
  const [catalog,setCatalog]=useState<Catalog|null>(null);const [units,setUnits]=useState<Unit[]>([]);const [boms,setBoms]=useState<BomRow[]>([]);const [loading,setLoading]=useState(true);const [busy,setBusy]=useState(false);const [error,setError]=useState('');const [success,setSuccess]=useState('');
  const [form,setForm]=useState({code:'',name:'',variantId:'',batchQuantity:'1',expectedOutput:'200',description:'',notes:'',effectiveFrom:today()});
  const [components,setComponents]=useState<BomComponent[]>([{itemId:'',quantity:'40',unitId:''}]);
  const [versionBom,setVersionBom]=useState('');const [versionComponents,setVersionComponents]=useState<BomComponent[]>([]);const [versionOutput,setVersionOutput]=useState('200');const [versionBatchQuantity,setVersionBatchQuantity]=useState('1');
  const reload=async()=>{setLoading(true);setError('');try{const [m,u,b]=await Promise.all([apiRequest<Catalog>('/masters'),apiRequest<{units:Unit[]}>('/units'),apiRequest<{boms:BomRow[]}>('/boms')]);setCatalog(m);setUnits(u.units);setBoms(b.boms);
    setForm(old=>({...old,variantId:old.variantId||m.productVariants.find(v=>v.isActive)?.id||'',}));
    setComponents(old=>old.map((x,i)=>({...x,itemId:x.itemId||m.items.find(it=>it.isActive&&['raw_material','packaging'].includes(it.itemType))?.id||'',unitId:x.unitId||m.items.find(it=>it.isActive&&['raw_material','packaging'].includes(it.itemType))?.baseUnitId||''})));}
    catch(e){setError(errText(e));}finally{setLoading(false);}};
  useEffect(()=>{void reload();},[]);
  const activeItems=catalog?.items.filter(i=>i.isActive&&['raw_material','packaging'].includes(i.itemType))??[];
  const setComponent=(index:number,patch:Partial<BomComponent>)=>setComponents(old=>old.map((c,i)=>i===index?{...c,...patch}:c));
  const create=async(e:FormEvent)=>{e.preventDefault();setBusy(true);setError('');setSuccess('');try{const result=await apiRequest<{bom:{id:string;draftVersion:{id:string}}}>('/boms',{method:'POST',body:JSON.stringify({code:form.code,name:form.name,productVariantId:form.variantId,
      description:form.description,batchQuantity:Number(form.batchQuantity),expectedGoodOutput:Number(form.expectedOutput),effectiveFrom:form.effectiveFrom||null,notes:form.notes,
      components:components.map(c=>({inventoryItemId:c.itemId,quantity:Number(c.quantity),unitId:c.unitId}))})});
      setSuccess(`BOM created as draft. Activate version 1 after reviewing its components.`);setForm(old=>({...old,code:'',name:'',description:'',notes:''}));await reload();}
    catch(err){setError(errText(err));}finally{setBusy(false);}};
  const startVersion=(bom:BomRow)=>{setVersionBom(bom.id);setVersionOutput(bom.expectedGoodOutput??'200');setVersionBatchQuantity(bom.batchQuantity??'1');setVersionComponents(bom.components.map(c=>({itemId:c.itemId,quantity:c.quantity,unitId:c.unitId})));setError('');setSuccess('');};
  const createVersion=async(e:FormEvent)=>{e.preventDefault();setBusy(true);setError('');setSuccess('');try{await apiRequest(`/boms/${versionBom}/versions`,{method:'POST',body:JSON.stringify({batchQuantity:Number(versionBatchQuantity),expectedGoodOutput:Number(versionOutput),effectiveFrom:today(),notes:'Successor BOM version',components:versionComponents.map(c=>({inventoryItemId:c.itemId,quantity:Number(c.quantity),unitId:c.unitId}))})});setSuccess('New BOM draft version created. Activate it after review.');setVersionBom('');await reload();}catch(err){setError(errText(err));}finally{setBusy(false);}};
  const activate=async(bomId:string,versionId:string)=>{setBusy(true);setError('');setSuccess('');try{await apiRequest(`/boms/${bomId}/versions/${versionId}/activate`,{method:'POST'});setSuccess('BOM version activated. Previous active version was retired.');await reload();}catch(err){setError(errText(err));}finally{setBusy(false);}};
  return <div className="space-y-4"><Feedback error={error} success={success}/><Loading value={loading}/>
    {canManage&&<Card title="Create a BOM and first draft version"><form onSubmit={create} className="space-y-3">
      <div className="grid gap-3 md:grid-cols-3"><Input label="BOM code" value={form.code} onChange={e=>setForm({...form,code:e.target.value})} required placeholder="MURUKKU-200G-BOM"/><Input label="BOM name" value={form.name} onChange={e=>setForm({...form,name:e.target.value})} required/>
        <Select label="Product variant" value={form.variantId} onChange={e=>setForm({...form,variantId:e.target.value})}>{(catalog?.productVariants??[]).filter(v=>v.isActive).map(v=><option key={v.id} value={v.id}>{v.name} ({v.code})</option>)}</Select>
        <Input label="Expected good output per batch" type="number" min="0.001" step="any" value={form.expectedOutput} onChange={e=>setForm({...form,expectedOutput:e.target.value})}/>
        <Input label="BOM batch basis" type="number" min="0.001" step="any" value={form.batchQuantity} onChange={e=>setForm({...form,batchQuantity:e.target.value})}/>
        <Input label="Effective from" type="date" value={form.effectiveFrom} onChange={e=>setForm({...form,effectiveFrom:e.target.value})}/>
        <Input label="Description" value={form.description} onChange={e=>setForm({...form,description:e.target.value})}/>
      </div>
      <div className="border-t border-ink/10 pt-3"><div className="mb-2 flex items-center justify-between"><h3 className="font-semibold">BOM components</h3><Button type="button" v="ghost" onClick={()=>setComponents(old=>[...old,{itemId:activeItems[0]?.id??'',quantity:'1',unitId:activeItems[0]?.baseUnitId??''}])}>Add component</Button></div>
        <div className="space-y-2">{components.map((c,i)=>{const item=activeItems.find(x=>x.id===c.itemId);const dimension=units.find(x=>x.id===item?.baseUnitId)?.dimension;const options=units.filter(u=>u.isActive&&(!dimension||u.dimension===dimension));return <div key={i} className="grid items-end gap-2 md:grid-cols-[2fr_1fr_1fr_auto]">
          <Select label={`Component ${i+1}`} value={c.itemId} onChange={e=>{const next=activeItems.find(x=>x.id===e.target.value);setComponent(i,{itemId:e.target.value,unitId:next?.baseUnitId??''});}}>{activeItems.map(it=><option key={it.id} value={it.id}>{it.name} ({it.code})</option>)}</Select>
          <Input label="Quantity per batch" type="number" min="0.000001" step="any" value={c.quantity} onChange={e=>setComponent(i,{quantity:e.target.value})}/>
          <Select label="Unit" value={c.unitId} onChange={e=>setComponent(i,{unitId:e.target.value})}>{options.map(u=><option key={u.id} value={u.id}>{u.code}</option>)}</Select>
          <Button type="button" v="ghost" onClick={()=>setComponents(old=>old.filter((_,idx)=>idx!==i))} disabled={components.length===1}>Remove</Button>
        </div>;})}</div>
      </div>
      <Button v="primary" type="submit" disabled={busy||!form.variantId||components.some(c=>!c.itemId||!c.unitId||Number(c.quantity)<=0)}>Create draft BOM</Button>
    </form></Card>}
    <Card title="BOM register"><Table head={['BOM','Product variant','Active version','Expected output','Components','Version history','Action']} rows={boms.map(b=>[
      <span><b>{b.name}</b><span className="block text-xs text-steel">{b.code}</span></span>,b.variantName,b.activeVersionNo?`v${b.activeVersionNo}`:<Badge t="warn">No active version</Badge>,b.expectedGoodOutput??'—',
      b.components.map(c=>`${c.itemName}: ${c.quantity} ${c.unitCode}`).join(' · ')||'—',b.versions.map(v=>`v${v.versionNo} ${v.status} · ${v.components.map(c=>`${c.itemCode} ${c.quantity} ${c.unitCode}`).join(', ')}`).join(' / '),
      canManage?<div className="flex flex-wrap gap-1">{b.versions.filter(v=>v.status==='draft').map(v=><Button key={v.id} v="primary" disabled={busy} onClick={()=>void activate(b.id,v.id)}>Activate v{v.versionNo}</Button>)}<Button v="ghost" disabled={busy||!b.activeVersionId} onClick={()=>startVersion(b)}>New version</Button></div>:'—'
    ])}/></Card>
    {versionBom&&<Card title={`Create successor version — ${boms.find(b=>b.id===versionBom)?.name}`}><form onSubmit={createVersion} className="space-y-3"><div className="grid gap-3 md:grid-cols-2"><Input label="BOM batch basis" type="number" min="0.001" step="any" value={versionBatchQuantity} onChange={e=>setVersionBatchQuantity(e.target.value)}/><Input label="Expected good output per batch" type="number" min="0.001" step="any" value={versionOutput} onChange={e=>setVersionOutput(e.target.value)}/></div><div className="flex items-center justify-between"><h3 className="font-semibold">Successor components</h3><Button type="button" v="ghost" onClick={()=>setVersionComponents(old=>[...old,{itemId:activeItems[0]?.id??'',quantity:'1',unitId:activeItems[0]?.baseUnitId??''}])}>Add component</Button></div>
      {versionComponents.map((c,i)=>{const item=activeItems.find(x=>x.id===c.itemId);const dim=units.find(u=>u.id===item?.baseUnitId)?.dimension;return <div key={i} className="grid gap-2 md:grid-cols-3"><Select label="Component" value={c.itemId} onChange={e=>{const it=activeItems.find(x=>x.id===e.target.value);setVersionComponents(old=>old.map((x,j)=>i===j?{...x,itemId:e.target.value,unitId:it?.baseUnitId??''}:x));}}>{activeItems.map(it=><option key={it.id} value={it.id}>{it.name}</option>)}</Select><Input label="Quantity per batch" type="number" min="0.000001" step="any" value={c.quantity} onChange={e=>setVersionComponents(old=>old.map((x,j)=>i===j?{...x,quantity:e.target.value}:x))}/><Select label="Unit" value={c.unitId} onChange={e=>setVersionComponents(old=>old.map((x,j)=>i===j?{...x,unitId:e.target.value}:x))}>{units.filter(u=>u.isActive&&(!dim||u.dimension===dim)).map(u=><option key={u.id} value={u.id}>{u.code}</option>)}</Select><Button type="button" v="ghost" onClick={()=>setVersionComponents(old=>old.filter((_,idx)=>idx!==i))} disabled={versionComponents.length===1}>Remove</Button></div>;})}
      <div className="flex gap-2"><Button type="submit" v="primary" disabled={busy||Number(versionBatchQuantity)<=0||Number(versionOutput)<=0||!versionComponents.length||versionComponents.some(c=>!c.itemId||!c.unitId||Number(c.quantity)<=0)}>Create draft version</Button><Button type="button" v="ghost" onClick={()=>setVersionBom('')}>Cancel</Button></div></form></Card>}
  </div>;
}

// MODULE 08 — draft production runs snapshot the active BOM and post atomically.
export function ProductionWorkspace(){
  const {can}=useAuth();const [boms,setBoms]=useState<BomRow[]>([]);const [runs,setRuns]=useState<any[]>([]);const [selectedBom,setSelectedBom]=useState('');const [batchCount,setBatchCount]=useState('1');const [goodOutput,setGoodOutput]=useState('200');const [actuals,setActuals]=useState<Record<string,string>>({});const [units,setUnits]=useState<Unit[]>([]);
  const [loading,setLoading]=useState(true);const [busy,setBusy]=useState(false);const [error,setError]=useState('');const [success,setSuccess]=useState('');
  const selected=boms.find(b=>b.id===selectedBom);const activeComponents=selected?.components??[];
  const reload=async()=>{setLoading(true);setError('');try{const [b,r,u]=await Promise.all([apiRequest<{boms:BomRow[]}>('/boms'),apiRequest<{runs:any[]}>('/production/runs'),apiRequest<{units:Unit[]}>('/units')]);setBoms(b.boms);setRuns(r.runs);setUnits(u.units);setSelectedBom(old=>old||b.boms.find(x=>x.activeVersionId)?.id||'');}catch(e){setError(errText(e));}finally{setLoading(false);}};
  useEffect(()=>{void reload();},[]);
  useEffect(()=>{if(!selected)return;setActuals(Object.fromEntries(activeComponents.map(c=>[c.itemId,String(Number(c.quantity)*Number(batchCount))])));setGoodOutput(String(Number(selected.expectedGoodOutput??200)*Number(batchCount)));},[selectedBom,selected?.activeVersionId,batchCount]);
  const create=async(e:FormEvent)=>{e.preventDefault();setBusy(true);setError('');setSuccess('');try{const draft=await apiRequest<{run:{id:string;runNumber:string}}>('/production/runs',{method:'POST',body:JSON.stringify({bomVersionId:selected?.activeVersionId,batchCount:Number(batchCount),goodOutput:Number(goodOutput),
      actualLines:activeComponents.map(c=>({inventoryItemId:c.itemId,actualQuantity:Number(actuals[c.itemId]),actualUnitId:c.unitId}))})});setSuccess(`${draft.run.runNumber} created as draft. Review it, then post.`);await reload();}catch(e){setError(errText(e));}finally{setBusy(false);}};
  const action=async(id:string,path:string,message:string)=>{setBusy(true);setError('');setSuccess('');try{await apiRequest(path,{method:'POST'});setSuccess(message);await reload();}catch(e){setError(errText(e));}finally{setBusy(false);}};
  const explain=async(id:string)=>{const reason=window.prompt('Enter the supervisor investigation reason (evidence-based):');if(!reason)return;setBusy(true);setError('');try{await apiRequest(`/production/exceptions/${id}/explain`,{method:'PATCH',body:JSON.stringify({reason})});setSuccess('Investigation reason recorded.');await reload();}catch(e){setError(errText(e));}finally{setBusy(false);}};
  const acknowledge=async(id:string)=>{setBusy(true);setError('');try{await apiRequest(`/production/exceptions/${id}/acknowledge`,{method:'POST'});setSuccess('Exception acknowledged by reviewer.');await reload();}catch(e){setError(errText(e));}finally{setBusy(false);}};
  const reverse=async(id:string)=>{const reason=window.prompt('Why is this posted production run being reversed?');if(!reason||reason.trim().length<3)return;await action(id,`/production/runs/${id}/reverse`, 'Production run reversed with compensating stock movements.');};
  return <div className="space-y-4"><Feedback error={error} success={success}/><Loading value={loading}/>
    {can('production:manage')&&<Card title="Create production run from active BOM"><form onSubmit={create} className="space-y-3">
      <div className="grid gap-3 md:grid-cols-3"><Select label="Product / active BOM" value={selectedBom} onChange={e=>setSelectedBom(e.target.value)}>{boms.filter(b=>b.activeVersionId).map(b=><option key={b.id} value={b.id}>{b.variantName} · {b.code} · v{b.activeVersionNo}</option>)}</Select>
        <Input label="Number of standard batches" type="number" min="0.001" step="any" value={batchCount} onChange={e=>setBatchCount(e.target.value)}/>
        <Input label="Actual good output" type="number" min="0.001" step="any" value={goodOutput} onChange={e=>setGoodOutput(e.target.value)}/></div>
      <div className="border-t border-ink/10 pt-3"><h3 className="mb-2 font-semibold">Actual material and packaging consumption</h3><div className="grid gap-3 md:grid-cols-2">{activeComponents.map(c=><Input key={c.itemId} label={`${c.itemName} (${c.unitCode}) · BOM ${c.quantity} per batch`} type="number" min="0.000001" step="any" value={actuals[c.itemId]??''} onChange={e=>setActuals(old=>({...old,[c.itemId]:e.target.value}))}/>)}</div></div>
      <p className="text-xs text-steel">Posting checks available stock, records all material issues and good output in one database transaction, then creates variance and packaging-capacity exceptions.</p>
      <Button v="primary" type="submit" disabled={busy||!selected?.activeVersionId||activeComponents.some(c=>Number(actuals[c.itemId])<=0)}>Create draft run</Button>
    </form></Card>}
    <Card title="Production runs"><Table head={['Run','Product','BOM','Batches','Expected','Good output','Status','Action']} rows={runs.map(r=>[
      r.runNumber,r.productName,`${r.bomCode} v${r.bomVersionNo}`,r.batchCount,r.expectedOutput,r.goodOutput,<Badge t={r.status==='posted'?'ok':'warn'}>{r.status}</Badge>,
      <div className="flex gap-1">{r.status==='draft'&&can('production:post')?<Button disabled={busy} onClick={()=>void action(r.id,`/production/runs/${r.id}/post`,`${r.runNumber} posted successfully.`)}>Post run</Button>:null}{r.status==='posted'&&can('production:manage')?<Button v="ghost" disabled={busy} onClick={()=>void reverse(r.id)}>Reverse</Button>:null}{r.status!=='draft'&&r.status!=='posted'?'—':null}</div>
    ])}/></Card>
    <Card title="Production exceptions"><Table head={['Run','Exception','Expected','Actual','Variance','Status','Investigation','Review']} rows={runs.flatMap(r=>(r.exceptions??[]).map((x:any)=>[
      r.runNumber,x.type,x.expected,x.actual,x.variancePct==null?'—':`${Number(x.variancePct).toFixed(2)}%`,<Badge t={x.status==='acknowledged'?'ok':x.status==='open'?'warn':'info'}>{x.status}</Badge>,
      x.reason??(can('production:investigate')&&x.status==='open'?<Button v="ghost" disabled={busy} onClick={()=>void explain(x.id)}>Add reason</Button>:'Not explained'),
      x.status==='explained'&&can('production:review')?<Button disabled={busy} onClick={()=>void acknowledge(x.id)}>Acknowledge</Button>:'—'
    ]))}/></Card>
  </div>;
}

// MODULE 09 — submitted orders are owned by the salesman; approval reserves stock.
export function OrdersWorkspace(){
  const {user,can}=useAuth();const canCreate=can('orders:create');const canAny=can('orders:read:any');const canApprove=can('orders:approve');
  const [orders,setOrders]=useState<any[]>([]);const [options,setOptions]=useState<any>(null);const [access,setAccess]=useState<any>(null);
  const [customerId,setCustomerId]=useState('');const [requiredBy,setRequiredBy]=useState('');const [orderLines,setOrderLines]=useState<Array<{productVariantId:string;quantity:string}>>([{productVariantId:'',quantity:'150'}]);const [rejectReason,setRejectReason]=useState('');
  const [assignCustomer,setAssignCustomer]=useState('');const [assignSalesman,setAssignSalesman]=useState('');
  const [offlineOrders,setOfflineOrders]=useState<OfflineOrder[]>([]);const [browserOnline,setBrowserOnline]=useState(()=>navigator.onLine);
  const [loading,setLoading]=useState(true);const [busy,setBusy]=useState(false);const [error,setError]=useState('');const [success,setSuccess]=useState('');
  const refreshLocalQueue=async()=>{if(!user?.id)return;try{setOfflineOrders(await getOfflineOrders(user.id));}catch(e){setError(errText(e));}};
  const syncQueue=async()=>{if(!user?.id||!navigator.onLine)return;try{await flushOfflineOrders(user.id,()=>{void refreshLocalQueue();});await refreshLocalQueue();}catch(e){setError(errText(e));}};
  const reload=async()=>{
    setLoading(true);setError('');
    if(navigator.onLine){
      try{const orderData=await apiRequest<{orders:any[]}>('/orders');setOrders(orderData.orders);}catch(e){setError(errText(e));}
    }
    if(canCreate&&user?.id){
      try{const o=await apiRequest<any>('/orders/options');setOptions(o);await cacheOrderOptions(user.id,{customers:o.customers,products:o.products});
        setCustomerId(old=>old||o.customers[0]?.id||'');setOrderLines(old=>old.map(line=>({...line,productVariantId:line.productVariantId||o.products[0]?.id||''})));}
      catch(e){const cached=await getCachedOrderOptions(user.id).catch(()=>null);if(cached){setOptions(cached);setCustomerId(old=>old||cached.customers[0]?.id||'');setOrderLines(old=>old.map(line=>({...line,productVariantId:line.productVariantId||cached.products[0]?.id||''})));}
        else if(navigator.onLine)setError(errText(e));}
    }
    if(navigator.onLine&&can('orders:customer_assign')){try{const a=await apiRequest<any>('/orders/customer-access');setAccess(a);setAssignCustomer(old=>old||a.customers[0]?.id||'');setAssignSalesman(old=>old||a.salesmen[0]?.id||'');}catch(e){setError(errText(e));}}
    await refreshLocalQueue();setLoading(false);
  };
  useEffect(()=>{
    void reload();
    const handleOnline=()=>{setBrowserOnline(true);void syncQueue();void reload();};
    const handleOffline=()=>setBrowserOnline(false);
    const handleWorkerMessage=(event:MessageEvent)=>{if(event.data?.type==='FORGEIQ_ORDERS_SYNCED'){void refreshLocalQueue();void reload();}};
    window.addEventListener('online',handleOnline);window.addEventListener('offline',handleOffline);
    navigator.serviceWorker?.addEventListener('message',handleWorkerMessage);
    return()=>{window.removeEventListener('online',handleOnline);window.removeEventListener('offline',handleOffline);navigator.serviceWorker?.removeEventListener('message',handleWorkerMessage);};
  },[user?.id]);
  useEffect(()=>{if(browserOnline&&user?.id)void syncQueue();},[browserOnline,user?.id]);
  useEffect(()=>{
    if(!browserOnline||!user?.id)return;
    const retryAt=offlineOrders.filter(order=>order.state==='pending'&&typeof order.nextAttemptAt==='number')
      .reduce((earliest,order)=>Math.min(earliest,order.nextAttemptAt!),Number.POSITIVE_INFINITY);
    if(!Number.isFinite(retryAt))return;
    const timer=window.setTimeout(()=>{void syncQueue();},Math.max(0,retryAt-Date.now()));
    return()=>window.clearTimeout(timer);
  },[offlineOrders,browserOnline,user?.id]);
  const action=async(fn:()=>Promise<any>,message:string)=>{setBusy(true);setError('');setSuccess('');try{await fn();setSuccess(message);await reload();}catch(e){setError(errText(e));}finally{setBusy(false);}};
  const submitOrder=async(e:FormEvent)=>{
    e.preventDefault();if(!user?.id)return;setBusy(true);setError('');setSuccess('');
    const queuedAt=new Date().toISOString();const idempotencyKey=crypto.randomUUID();
    const payload={customerId,idempotencyKey,requiredBy:requiredBy||undefined,lines:orderLines.map(line=>({productVariantId:line.productVariantId,quantity:Number(line.quantity)}))};
    const saveOffline=async()=>{
      await queueOfflineOrder({ ...payload, actorUserId:user.id, createdAt:queuedAt });
      await refreshLocalQueue();await requestBackgroundSync();
      setSuccess('Order saved securely on this device. It is pending synchronization and is NOT yet approved by the factory.');
    };
    try{
      if(!navigator.onLine){await saveOffline();return;}
      try{
        await apiRequest('/orders',{method:'POST',body:JSON.stringify(payload)});
        setSuccess('Order submitted. It is awaiting factory approval.');await reload();
      }catch(e){
        // Validation/authorization errors must be shown, not disguised as offline orders.
        if(e instanceof Error && 'status' in e && typeof (e as any).status==='number' && (e as any).status<500){throw e;}
        await saveOffline();
      }
    }catch(e){setError(errText(e));}finally{setBusy(false);}
  };
  const retryOrder=async(order:OfflineOrder)=>{await updateOfflineOrder(order.idempotencyKey,{state:'pending',nextAttemptAt:undefined,lastError:undefined});await refreshLocalQueue();await syncQueue();};
  const assign=async(e:FormEvent)=>{e.preventDefault();await action(()=>apiRequest('/orders/customer-access',{method:'POST',body:JSON.stringify({customerId:assignCustomer,salesmanUserId:assignSalesman,assigned:true})}),'Customer assigned to salesman.');};
  const generateInvoice=(id:string)=>action(()=>apiRequest(`/billing/orders/${id}/invoice`,{method:'POST'}),'GST invoice created.');
  return <div className="space-y-4"><Feedback error={error} success={success}/><Loading value={loading}/>
    <Card title="Salesman connectivity" right={<Badge t={browserOnline?'ok':'warn'}>{browserOnline?'Online':'Offline'}</Badge>}>
      <p className="text-sm text-steel">Orders can be captured while offline after the customer and product catalogue has been cached on this device. Local orders remain visibly pending until the server accepts them. Approval and stock reservation always happen on the server.</p>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-steel"><span>{offlineOrders.length} locally stored order(s)</span><span>·</span><span>{offlineOrders.filter(o=>o.state==='pending'||o.state==='syncing').length} awaiting sync</span><Button v="ghost" disabled={!browserOnline||busy} onClick={()=>void syncQueue()}>Sync now</Button></div>
    </Card>
    {canCreate&&<Card title="Submit a customer order"><form onSubmit={submitOrder} className="space-y-3">
      <div className="grid gap-3 md:grid-cols-2"><Select label="Assigned customer" value={customerId} onChange={e=>setCustomerId(e.target.value)}>{(options?.customers??[]).map((c:any)=><option key={c.id} value={c.id}>{c.name} · {c.state}</option>)}</Select><Input label="Required by / delivery date (optional)" type="date" min={today()} value={requiredBy} onChange={e=>setRequiredBy(e.target.value)}/></div>
      <div className="flex items-center justify-between"><h3 className="font-semibold">Order lines</h3><Button type="button" v="ghost" onClick={()=>setOrderLines(old=>[...old,{productVariantId:options?.products?.[0]?.id??'',quantity:'1'}])}>Add product</Button></div>
      {orderLines.map((line,index)=><div key={index} className="grid items-end gap-2 md:grid-cols-[2fr_1fr_auto]">
        <Select label={`Product ${index+1}`} value={line.productVariantId} onChange={e=>setOrderLines(old=>old.map((x,i)=>i===index?{...x,productVariantId:e.target.value}:x))}>{(options?.products??[]).map((v:any)=><option key={v.id} value={v.id}>{v.name} · {v.packWeightG} g · {inr(Number(v.sellingPricePaise))}</option>)}</Select>
        <Input label="Quantity (whole packs)" type="number" min="1" step="1" value={line.quantity} onChange={e=>setOrderLines(old=>old.map((x,i)=>i===index?{...x,quantity:e.target.value}:x))}/>
        <Button type="button" v="ghost" disabled={orderLines.length===1} onClick={()=>setOrderLines(old=>old.filter((_,i)=>i!==index))}>Remove</Button>
      </div>)}
      <Button v="primary" type="submit" disabled={busy||!customerId||!orderLines.length||!options?.products?.length||orderLines.some(line=>!line.productVariantId||!Number.isInteger(Number(line.quantity))||Number(line.quantity)<=0)}>{browserOnline?'Submit order':'Save offline order'}</Button>
      <p className="text-xs text-steel">A stable client UUID protects retries from duplicate server orders. The offline copy stores only the customer/product IDs, quantities and order note. On reconnect, the server revalidates current assignments, active products and pricing.</p>
    </form></Card>}
    {offlineOrders.length>0&&<Card title="Offline order queue" right={<Button v="ghost" onClick={()=>void refreshLocalQueue()}>Refresh queue</Button>}>
      <Table head={['Captured','Customer ID','Lines','Sync state','Server result / issue','Action']} rows={offlineOrders.map(order=>[
        new Date(order.createdAt).toLocaleString(),order.customerId,order.lines.map(line=>`${line.quantity} × ${line.productVariantId.slice(0,8)}`).join(', '),
        <Badge t={order.state==='synced'?'ok':order.state==='conflict'?'bad':order.state==='auth_required'?'warn':'info'}>{order.state.replace('_',' ')}</Badge>,
        order.state==='synced'?order.serverOrderNumber??order.serverOrderId??'Accepted by server':order.lastError??'Waiting for connection',
        (order.state==='conflict'||order.state==='auth_required')?<Button v="ghost" disabled={!browserOnline||busy} onClick={()=>void retryOrder(order)}>Retry</Button>:order.state==='pending'?<Button v="ghost" disabled={!browserOnline||busy} onClick={()=>void retryOrder(order)}>Sync</Button>:'—'
      ])}/>
    </Card>}
    {can('orders:customer_assign')&&<Card title="Salesman customer access"><form onSubmit={assign} className="grid gap-3 md:grid-cols-3">
      <Select label="Customer" value={assignCustomer} onChange={e=>setAssignCustomer(e.target.value)}>{(access?.customers??[]).map((c:any)=><option key={c.id} value={c.id}>{c.name}</option>)}</Select>
      <Select label="Salesman" value={assignSalesman} onChange={e=>setAssignSalesman(e.target.value)}>{(access?.salesmen??[]).map((u:any)=><option key={u.id} value={u.id}>{u.fullName} · {u.email}</option>)}</Select>
      <div className="flex items-end"><Button v="primary" type="submit" disabled={busy||!assignCustomer||!assignSalesman}>Assign customer</Button></div>
    </form><div className="mt-3"><Table head={['Customer','Salesman','Email','Action']} rows={(access?.assignments??[]).map((a:any)=>[a.customerName,a.salesmanName,a.email,<Button v="ghost" onClick={()=>void action(()=>apiRequest('/orders/customer-access',{method:'POST',body:JSON.stringify({customerId:a.customerId,salesmanUserId:a.salesmanUserId,assigned:false})}),'Customer assignment removed.')}>Unassign</Button>])}/></div></Card>}
    <Card title={canAny?'Factory order queue':'My server-accepted orders'} right={<Button v="ghost" onClick={()=>void reload()}>Refresh</Button>}>
      <Table head={['Order','Customer','Salesman','Required by','Items','Subtotal','Status','Reserved','Actions']} rows={orders.map(o=>[
        <b>{o.orderNumber}</b>,`${o.customerName} · ${o.state}`,o.salesmanName,o.requiredBy??'—',(o.lines??[]).map((l:any)=>`${l.productName} × ${l.quantity}`).join(', '),inr(Number(o.subtotalPaise)),
        <Badge t={o.status==='dispatched'?'ok':o.status==='rejected'?'bad':o.status==='submitted'?'warn':'info'}>{o.status}</Badge>,`${o.reservedQuantity??0} reserved`,
        <div className="flex flex-wrap gap-1">{canApprove&&o.status==='submitted'&&<Button disabled={busy} onClick={()=>void action(()=>apiRequest(`/orders/${o.id}/approve`,{method:'POST'}),`${o.orderNumber} approved and stock reserved.`)}>Approve</Button>}
        {canApprove&&o.status==='submitted'&&<Button v="ghost" disabled={busy||rejectReason.trim().length<3} onClick={()=>void action(()=>apiRequest(`/orders/${o.id}/reject`,{method:'POST',body:JSON.stringify({reason:rejectReason})}),`${o.orderNumber} rejected.`)}>Reject</Button>}
        {can('invoices:create')&&o.status==='approved'&&<Button v="primary" disabled={busy} onClick={()=>void generateInvoice(o.id)}>Create invoice</Button>}
        {o.invoiceNumber&&<span className="self-center text-xs text-steel">{o.invoiceNumber}</span>}</div>
      ])}/>
      {canApprove&&<div className="mt-3 max-w-md"><Input label="Reason for rejecting selected submitted order" value={rejectReason} onChange={e=>setRejectReason(e.target.value)} placeholder="Explain why the order cannot be accepted"/></div>}
    </Card>
  </div>;
}

// MODULE 10 — invoice snapshots are immutable; dispatch is a separate stock posting.
export function BillingWorkspace(){
  const {can}=useAuth();const [invoices,setInvoices]=useState<any[]>([]);const [printInvoice,setPrintInvoice]=useState<any|null>(null);const [loading,setLoading]=useState(true);const [busy,setBusy]=useState(false);const [error,setError]=useState('');const [success,setSuccess]=useState('');const [creditReasons,setCreditReasons]=useState<Record<string,string>>({});
  const reload=async()=>{setLoading(true);setError('');try{const data=await apiRequest<{invoices:any[]}>('/billing/invoices');setInvoices(data.invoices);}catch(e){setError(errText(e));}finally{setLoading(false);}};
  useEffect(()=>{void reload();},[]);
  useEffect(()=>{if(!printInvoice)return;const timer=window.setTimeout(()=>window.print(),100);const after=()=>setPrintInvoice(null);window.addEventListener('afterprint',after,{once:true});return()=>{window.clearTimeout(timer);window.removeEventListener('afterprint',after);};},[printInvoice]);
  const action=async(fn:()=>Promise<any>,message:string)=>{setBusy(true);setError('');setSuccess('');try{const result=await fn();setSuccess(message);await reload();return result;}catch(e){setError(errText(e));return null;}finally{setBusy(false);}};
  return <>
    <div className="print:hidden space-y-4"><Feedback error={error} success={success}/><Loading value={loading}/>
    <div className="grid gap-3 sm:grid-cols-3"><Stat l="Invoices" v={invoices.length}/><Stat l="Issued" v={invoices.filter(i=>i.status==='issued').length}/><Stat l="Credited" v={invoices.filter(i=>i.status==='credited').length}/></div>
    <Card title="GST invoices and dispatch" right={<Button v="ghost" onClick={()=>void reload()}>Refresh</Button>}>
      <Table head={['Invoice','Date','Customer','Taxable','CGST','SGST','IGST','Total','Status','Dispatch','Actions']} rows={invoices.map(i=>[
        <b>{i.invoiceNumber}</b>,String(i.invoiceDate).slice(0,10),`${i.customerName} · ${i.state}`,inr(Number(i.taxablePaise)),inr(Number(i.cgstPaise)),inr(Number(i.sgstPaise)),inr(Number(i.igstPaise)),<b>{inr(Number(i.totalPaise))}</b>,
        <Badge t={i.status==='issued'?'ok':'bad'}>{i.status}</Badge>,i.dispatchNumber??'Not dispatched',
        <div className="flex flex-wrap gap-1"><Button v="ghost" disabled={busy} onClick={()=>setPrintInvoice(i)}>Print / Save PDF</Button>{can('dispatch:create')&&i.status==='issued'&&!i.dispatchNumber&&<Button disabled={busy} onClick={()=>void action(()=>apiRequest(`/billing/invoices/${i.id}/dispatch`,{method:'POST',body:JSON.stringify({notes:'Dispatched after stock reservation verification.'})}),`${i.invoiceNumber} dispatched and stock ledger updated.`)}>Dispatch</Button>}
        {can('billing:credit')&&i.status==='issued'&&<Button v="ghost" disabled={busy||!(creditReasons[i.id]??'').trim()} onClick={()=>void action(()=>apiRequest(`/billing/invoices/${i.id}/credit-note`,{method:'POST',body:JSON.stringify({reason:creditReasons[i.id]})}),`Credit note issued for ${i.invoiceNumber}.`)}>Credit note</Button>}</div>
      ])}/>
    </Card>
    {invoices.some(i=>i.status==='issued'&&can('billing:credit'))&&<Card title="Credit-note reasons"><p className="mb-3 text-sm text-steel">Credit notes preserve the original invoice snapshot. For already-dispatched goods, this financial document does not automatically put returned goods back into inventory; accepted returns require the later returns workflow.</p>
      <div className="grid gap-3 md:grid-cols-2">{invoices.filter(i=>i.status==='issued'&&can('billing:credit')).map(i=><Input key={i.id} label={`${i.invoiceNumber} — reason`} value={creditReasons[i.id]??''} onChange={e=>setCreditReasons(old=>({...old,[i.id]:e.target.value}))} placeholder="Cancellation / price correction reason"/>)}</div>
    </Card>}
    <Card title="Invoice line snapshots"><Table head={['Invoice','Product','HSN','Qty','Unit price','Taxable','GST']} rows={invoices.flatMap(i=>(i.lines??[]).map((line:any)=>[i.invoiceNumber,line.productName,line.hsnCode??'—',line.quantity,inr(Number(line.unitPricePaise)),inr(Number(line.taxablePaise)),`${(Number(line.gstRateBps)/100).toFixed(2)}%`]))}/></Card>
    </div>
    {printInvoice&&<div className="hidden print:block bg-white p-8 text-black"><div className="mb-8 flex items-start justify-between gap-6"><div><h1 className="text-2xl font-bold">{printInvoice.factorySnapshot?.factoryName??'ForgeIQ Factory'}</h1><p>{printInvoice.factorySnapshot?.address}</p><p>{printInvoice.factorySnapshot?.city}, {printInvoice.factorySnapshot?.state}</p><p>GSTIN: {printInvoice.factorySnapshot?.gstin??'—'}</p></div><div className="text-right"><h2 className="text-xl font-bold">TAX INVOICE</h2><p><b>{printInvoice.invoiceNumber}</b></p><p>Date: {String(printInvoice.invoiceDate).slice(0,10)}</p><p>Financial year: {printInvoice.financialYear}</p></div></div>
      <div className="mb-6 grid grid-cols-2 gap-8"><div><h3 className="mb-1 font-bold">Bill to</h3><p>{printInvoice.customerSnapshot?.name}</p><p>{printInvoice.customerSnapshot?.billingAddress}</p><p>{printInvoice.customerSnapshot?.state} ({printInvoice.customerSnapshot?.stateCode})</p><p>GSTIN: {printInvoice.customerSnapshot?.gstin??'—'}</p></div><div><h3 className="mb-1 font-bold">Tax treatment</h3><p>{printInvoice.taxSnapshot?.intraState?'Intra-state: CGST + SGST':'Inter-state: IGST'}</p><p className="text-xs">{printInvoice.taxSnapshot?.note}</p></div></div>
      <table className="mb-6 w-full border-collapse text-sm"><thead><tr className="border-b border-black text-left"><th className="py-2">Product</th><th>HSN</th><th>Qty</th><th>Rate</th><th>Taxable</th><th>GST</th></tr></thead><tbody>{(printInvoice.lines??[]).map((line:any)=><tr key={line.id} className="border-b border-gray-300"><td className="py-2">{line.productName}</td><td>{line.hsnCode??'—'}</td><td>{line.quantity}</td><td>{inr(Number(line.unitPricePaise))}</td><td>{inr(Number(line.taxablePaise))}</td><td>{(Number(line.gstRateBps)/100).toFixed(2)}%</td></tr>)}</tbody></table>
      <div className="ml-auto w-72 space-y-1 text-right text-sm"><p>Taxable value: <b>{inr(Number(printInvoice.taxablePaise))}</b></p>{Number(printInvoice.cgstPaise)>0&&<p>CGST: {inr(Number(printInvoice.cgstPaise))}</p>}{Number(printInvoice.sgstPaise)>0&&<p>SGST: {inr(Number(printInvoice.sgstPaise))}</p>}{Number(printInvoice.igstPaise)>0&&<p>IGST: {inr(Number(printInvoice.igstPaise))}</p>}<p className="border-t border-black pt-2 text-lg font-bold">Total: {inr(Number(printInvoice.totalPaise))}</p></div>
      <p className="mt-10 border-t border-gray-300 pt-3 text-xs">This is an exercise/demo invoice generated by ForgeIQ. It is not integrated with government GST filing systems.</p></div>}
  </>;
}
