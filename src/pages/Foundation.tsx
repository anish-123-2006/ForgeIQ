import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Badge, Button, Card, Input, Select, Table } from '../components/ui';
import { apiRequest } from '../lib/api';
import { inr } from '../lib/utils';
import { useAuth } from '../lib/auth';

type Unit = { id: string; code: string; label: string; dimension: string; precision: number; isBase: boolean; isActive: boolean };
type Catalog = {
  items: Array<{id:string;code:string;name:string;itemType:string;description:string;standardCostPaise:number|null;trackStock:boolean;isActive:boolean;baseUnitId:string;baseUnitCode:string;baseUnitLabel:string;onHand:string}>;
  productFamilies: Array<{id:string;code:string;name:string;category:string;description:string;isActive:boolean}>;
  productVariants: Array<{id:string;code:string;name:string;familyId:string;familyName:string;inventoryItemId:string;inventoryItemCode:string;packWeightG:number;sellingPricePaise:number;hsnCode:string|null;gstRateBps:number;isActive:boolean}>;
  customers: Array<{id:string;code:string;name:string;customerType:string;state:string;stateCode:string|null;gstin:string|null;email:string|null;phone:string|null;billingAddress:string;creditLimitPaise:number;isActive:boolean;activePriceListId:string|null;activePriceListName:string|null}>;
  suppliers: Array<{id:string;code:string;name:string;state:string;stateCode:string|null;gstin:string|null;email:string|null;phone:string|null;address:string;isActive:boolean}>;
  priceLists: Array<{id:string;code:string;name:string;currency:string;validFrom:string|null;validTo:string|null;isDefault:boolean;isActive:boolean;items:Array<{variantId:string;variantName:string;unitPricePaise:number}>}>;
};

const ITEM_TYPES = [{value:'raw_material',label:'Raw material'},{value:'packaging',label:'Packaging'},{value:'finished_good',label:'Finished good'}];
const CUSTOMER_TYPES = [{value:'retailer',label:'Retailer'},{value:'distributor',label:'Distributor'},{value:'wholesaler',label:'Wholesaler'},{value:'other',label:'Other'}];
const moneyToPaise = (value: string) => {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0 || amount > Number.MAX_SAFE_INTEGER / 100) throw new Error('Enter a valid non-negative rupee amount.');
  return Math.round(amount * 100);
};
const prettyDate = (value?: string | null) => value ? new Date(value).toLocaleDateString() : '—';

function ErrorMessage({ value }: { value: string }) {
  return value ? <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{value}</div> : null;
}

export function MasterDataPage() {
  const { can } = useAuth();
  const canManage = can('masters:manage');
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [units, setUnits] = useState<Unit[]>([]);
  const [tab, setTab] = useState('items');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [itemForm,setItemForm]=useState({code:'',name:'',itemType:'raw_material',baseUnitId:'',standardCost:'',description:''});
  const [familyForm,setFamilyForm]=useState({code:'',name:'',category:'Snacks',description:''});
  const [variantForm,setVariantForm]=useState({familyId:'',inventoryItemId:'',code:'',name:'',packWeightG:'200',price:'50',hsnCode:'',gstRate:'5'});
  const [customerForm,setCustomerForm]=useState({code:'',name:'',customerType:'retailer',state:'Tamil Nadu',stateCode:'33',gstin:'',email:'',phone:'',billingAddress:'',creditLimit:'0'});
  const [supplierForm,setSupplierForm]=useState({code:'',name:'',state:'Tamil Nadu',stateCode:'33',gstin:'',email:'',phone:'',address:''});
  const [priceListForm,setPriceListForm]=useState({code:'',name:'',isDefault:false,validFrom:'',validTo:''});
  const [priceItemForm,setPriceItemForm]=useState({priceListId:'',variantId:'',price:'50'});
  const [customerPriceForm,setCustomerPriceForm]=useState({customerId:'',priceListId:'',validFrom:new Date().toISOString().slice(0,10)});

  const reload=async()=>{
    setLoading(true);setError('');
    try{
      const [masterData,unitData]=await Promise.all([apiRequest<Catalog>('/masters'),apiRequest<{units:Unit[]}>('/units')]);
      setCatalog(masterData);setUnits(unitData.units);
      setItemForm(old=>({...old,baseUnitId:old.baseUnitId||unitData.units.find(u=>u.isBase)?.id||unitData.units[0]?.id||''}));
      setVariantForm(old=>({...old,familyId:old.familyId||masterData.productFamilies[0]?.id||'',inventoryItemId:old.inventoryItemId||masterData.items.find(i=>i.itemType==='finished_good')?.id||''}));
      setPriceItemForm(old=>({...old,priceListId:old.priceListId||masterData.priceLists[0]?.id||'',variantId:old.variantId||masterData.productVariants[0]?.id||''}));
      setCustomerPriceForm(old=>({...old,customerId:old.customerId||masterData.customers[0]?.id||'',priceListId:old.priceListId||masterData.priceLists[0]?.id||''}));
    }catch(e){setError((e as Error).message);}finally{setLoading(false);}
  };
  useEffect(()=>{void reload();},[]);

  const perform=async(label:string,fn:()=>Promise<unknown>)=>{
    setBusy(true);setError('');setSuccess('');
    try{await fn();setSuccess(label);await reload();}
    catch(e){setError((e as Error).message);}finally{setBusy(false);}
  };
  const submit=(fn:()=>Promise<unknown>,message:string)=>(event:FormEvent)=>{event.preventDefault();void perform(message,fn);};

  const deactivate=async(type:string,id:string,isActive:boolean)=>perform(`${type} ${isActive?'deactivated':'activated'}.`,()=>apiRequest(`/masters/${type}/${id}`,{method:'PATCH',body:JSON.stringify({isActive:!isActive})}));

  const tabs=[['items','Inventory items'],['products','Products & variants'],['customers','Customers'],['suppliers','Suppliers'],['prices','Price lists']];
  return <div className="space-y-4">
    <Card title="Master data" right={<Button v="ghost" onClick={()=>void reload()}>Refresh</Button>}>
      <p className="mb-3 text-sm text-steel">Central reference records used by purchasing, inventory, production, sales and reporting. Transactions reference stable record IDs; referenced masters should be deactivated rather than deleted.</p>
      <div className="flex flex-wrap gap-2">{tabs.map(([key,label])=><Button key={key} v={tab===key?'primary':'ghost'} onClick={()=>setTab(key)}>{label}</Button>)}</div>
      {error&&<div className="mt-3"><ErrorMessage value={error}/></div>}{success&&<div className="mt-3"><Badge t="ok">{success}</Badge></div>}
      {loading&&<p className="mt-4 text-sm text-steel">Loading master records…</p>}
    </Card>

    {!loading&&catalog&&tab==='items'&&<>
      {canManage&&<Card title="Create inventory item"><form onSubmit={submit(()=>apiRequest('/masters/items',{method:'POST',body:JSON.stringify({code:itemForm.code,name:itemForm.name,itemType:itemForm.itemType,baseUnitId:itemForm.baseUnitId,standardCostPaise:itemForm.standardCost?moneyToPaise(itemForm.standardCost):null,description:itemForm.description})}), 'Inventory item created.')} className="grid gap-3 md:grid-cols-3">
        <Input label="Item code" value={itemForm.code} onChange={e=>setItemForm({...itemForm,code:e.target.value})} required placeholder="e.g. CHILLI-POWDER"/>
        <Input label="Item name" value={itemForm.name} onChange={e=>setItemForm({...itemForm,name:e.target.value})} required/>
        <Select label="Item type" value={itemForm.itemType} onChange={e=>setItemForm({...itemForm,itemType:e.target.value})}>{ITEM_TYPES.map(t=><option key={t.value} value={t.value}>{t.label}</option>)}</Select>
        <Select label="Base unit" value={itemForm.baseUnitId} onChange={e=>setItemForm({...itemForm,baseUnitId:e.target.value})}>{units.map(u=><option key={u.id} value={u.id}>{u.label} ({u.code}) · {u.dimension}</option>)}</Select>
        <Input label="Standard cost (₹ per base unit)" type="number" min="0" step="0.01" value={itemForm.standardCost} onChange={e=>setItemForm({...itemForm,standardCost:e.target.value})}/>
        <Input label="Description" value={itemForm.description} onChange={e=>setItemForm({...itemForm,description:e.target.value})}/>
        <div className="md:col-span-3"><Button v="primary" type="submit" disabled={busy||!itemForm.baseUnitId}>Create item</Button></div>
      </form></Card>}
      <Card title="Inventory item catalogue"><Table head={['Code','Item','Type','Base unit','On hand','Standard cost','Status','Action']} rows={catalog.items.map(item=>[
        item.code,item.name,item.itemType.replace('_',' '),item.baseUnitCode,`${Number(item.onHand).toLocaleString()} ${item.baseUnitCode}`,
        item.standardCostPaise==null?'—':inr(Number(item.standardCostPaise)),<Badge t={item.isActive?'ok':'bad'}>{item.isActive?'Active':'Inactive'}</Badge>,
        canManage?<Button v="ghost" disabled={busy} onClick={()=>void deactivate('items',item.id,item.isActive)}>{item.isActive?'Deactivate':'Activate'}</Button>:'—'
      ])}/></Card>
    </>}

    {!loading&&catalog&&tab==='products'&&<>
      {canManage&&<div className="grid gap-4 xl:grid-cols-2">
        <Card title="Create product family"><form onSubmit={submit(()=>apiRequest('/masters/product-families',{method:'POST',body:JSON.stringify(familyForm)}),'Product family created.')} className="space-y-3">
          <Input label="Family code" value={familyForm.code} onChange={e=>setFamilyForm({...familyForm,code:e.target.value})} required/>
          <Input label="Family name" value={familyForm.name} onChange={e=>setFamilyForm({...familyForm,name:e.target.value})} required/>
          <Input label="Category" value={familyForm.category} onChange={e=>setFamilyForm({...familyForm,category:e.target.value})}/>
          <Input label="Description" value={familyForm.description} onChange={e=>setFamilyForm({...familyForm,description:e.target.value})}/>
          <Button v="primary" type="submit" disabled={busy}>Create family</Button>
        </form></Card>
        <Card title="Create product variant"><form onSubmit={submit(()=>apiRequest('/masters/product-variants',{method:'POST',body:JSON.stringify({familyId:variantForm.familyId,inventoryItemId:variantForm.inventoryItemId,code:variantForm.code,name:variantForm.name,packWeightG:Number(variantForm.packWeightG),sellingPricePaise:moneyToPaise(variantForm.price),hsnCode:variantForm.hsnCode||null,gstRateBps:Math.round(Number(variantForm.gstRate)*100)})}),'Product variant created.')} className="grid gap-3 sm:grid-cols-2">
          <Select label="Product family" value={variantForm.familyId} onChange={e=>setVariantForm({...variantForm,familyId:e.target.value})}>{catalog.productFamilies.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</Select>
          <Select label="Finished-goods inventory item" value={variantForm.inventoryItemId} onChange={e=>setVariantForm({...variantForm,inventoryItemId:e.target.value})}>{catalog.items.filter(i=>i.itemType==='finished_good').map(i=><option key={i.id} value={i.id}>{i.name} ({i.code})</option>)}</Select>
          <Input label="Variant code" value={variantForm.code} onChange={e=>setVariantForm({...variantForm,code:e.target.value})} required/>
          <Input label="Variant name" value={variantForm.name} onChange={e=>setVariantForm({...variantForm,name:e.target.value})} required/>
          <Input label="Pack weight (grams)" type="number" min="1" value={variantForm.packWeightG} onChange={e=>setVariantForm({...variantForm,packWeightG:e.target.value})}/>
          <Input label="Selling price (₹)" type="number" min="0" step="0.01" value={variantForm.price} onChange={e=>setVariantForm({...variantForm,price:e.target.value})}/>
          <Input label="HSN code" value={variantForm.hsnCode} onChange={e=>setVariantForm({...variantForm,hsnCode:e.target.value})}/>
          <Input label="GST rate (%)" type="number" min="0" max="100" step="0.01" value={variantForm.gstRate} onChange={e=>setVariantForm({...variantForm,gstRate:e.target.value})}/>
          <div className="sm:col-span-2"><Button v="primary" type="submit" disabled={busy||!variantForm.familyId||!variantForm.inventoryItemId}>Create variant</Button></div>
        </form></Card>
      </div>}
      <Card title="Product families"><Table head={['Code','Family','Category','Status','Action']} rows={catalog.productFamilies.map(f=>[f.code,f.name,f.category,<Badge t={f.isActive?'ok':'bad'}>{f.isActive?'Active':'Inactive'}</Badge>,canManage?<Button v="ghost" disabled={busy} onClick={()=>void perform('Family status updated.',()=>apiRequest(`/masters/product-families/${f.id}`,{method:'PATCH',body:JSON.stringify({isActive:!f.isActive})}))}>{f.isActive?'Deactivate':'Activate'}</Button>:'—'])}/></Card>
      <Card title="Product variants and pack sizes"><Table head={['Variant','Family','Pack size','Finished item','Selling price','GST','Status','Action']} rows={catalog.productVariants.map(v=>[v.name,v.familyName,`${v.packWeightG} g`,v.inventoryItemCode,inr(Number(v.sellingPricePaise)),`${(v.gstRateBps/100).toFixed(2)}%`,<Badge t={v.isActive?'ok':'bad'}>{v.isActive?'Active':'Inactive'}</Badge>,canManage?<Button v="ghost" disabled={busy} onClick={()=>void perform('Variant status updated.',()=>apiRequest(`/masters/product-variants/${v.id}`,{method:'PATCH',body:JSON.stringify({isActive:!v.isActive})}))}>{v.isActive?'Deactivate':'Activate'}</Button>:'—'])}/></Card>
    </>}

    {!loading&&catalog&&tab==='customers'&&<>
      {canManage&&<Card title="Create customer"><form onSubmit={submit(()=>apiRequest('/masters/customers',{method:'POST',body:JSON.stringify({...customerForm,gstin:customerForm.gstin||null,email:customerForm.email||null,phone:customerForm.phone||null,creditLimitPaise:moneyToPaise(customerForm.creditLimit)})}),'Customer created.')} className="grid gap-3 md:grid-cols-3">
        <Input label="Customer code" value={customerForm.code} onChange={e=>setCustomerForm({...customerForm,code:e.target.value})} required/>
        <Input label="Customer name" value={customerForm.name} onChange={e=>setCustomerForm({...customerForm,name:e.target.value})} required/>
        <Select label="Customer type" value={customerForm.customerType} onChange={e=>setCustomerForm({...customerForm,customerType:e.target.value})}>{CUSTOMER_TYPES.map(t=><option key={t.value} value={t.value}>{t.label}</option>)}</Select>
        <Input label="State" value={customerForm.state} onChange={e=>setCustomerForm({...customerForm,state:e.target.value})} required/>
        <Input label="State code" value={customerForm.stateCode} onChange={e=>setCustomerForm({...customerForm,stateCode:e.target.value})}/>
        <Input label="GSTIN" value={customerForm.gstin} onChange={e=>setCustomerForm({...customerForm,gstin:e.target.value})}/>
        <Input label="Email" type="email" value={customerForm.email} onChange={e=>setCustomerForm({...customerForm,email:e.target.value})}/>
        <Input label="Phone" value={customerForm.phone} onChange={e=>setCustomerForm({...customerForm,phone:e.target.value})}/>
        <Input label="Credit limit (₹)" type="number" min="0" step="0.01" value={customerForm.creditLimit} onChange={e=>setCustomerForm({...customerForm,creditLimit:e.target.value})}/>
        <div className="md:col-span-3"><Input label="Billing address" value={customerForm.billingAddress} onChange={e=>setCustomerForm({...customerForm,billingAddress:e.target.value})}/></div>
        <div className="md:col-span-3"><Button v="primary" type="submit" disabled={busy}>Create customer</Button></div>
      </form></Card>}
      {canManage&&<Card title="Assign customer price list"><form onSubmit={submit(()=>apiRequest(`/masters/customers/${customerPriceForm.customerId}/price-list`,{method:'PUT',body:JSON.stringify({priceListId:customerPriceForm.priceListId,validFrom:customerPriceForm.validFrom})}),'Customer price list assigned.')} className="grid gap-3 md:grid-cols-3"><Select label="Customer" value={customerPriceForm.customerId} onChange={e=>setCustomerPriceForm({...customerPriceForm,customerId:e.target.value})}>{catalog.customers.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</Select><Select label="Price list" value={customerPriceForm.priceListId} onChange={e=>setCustomerPriceForm({...customerPriceForm,priceListId:e.target.value})}>{catalog.priceLists.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</Select><Input label="Effective from" type="date" value={customerPriceForm.validFrom} onChange={e=>setCustomerPriceForm({...customerPriceForm,validFrom:e.target.value})}/><div className="md:col-span-3"><Button v="primary" type="submit" disabled={busy||!customerPriceForm.customerId||!customerPriceForm.priceListId}>Assign price list</Button></div></form></Card>}
      <Card title="Customer directory"><Table head={['Code','Customer','Type','Place of supply','GSTIN','Price list','Credit limit','Status','Action']} rows={catalog.customers.map(c=>[c.code,c.name,c.customerType,`${c.state}${c.stateCode?` (${c.stateCode})`:''}`,c.gstin??'—',c.activePriceListName??'Default',inr(Number(c.creditLimitPaise)),<Badge t={c.isActive?'ok':'bad'}>{c.isActive?'Active':'Inactive'}</Badge>,canManage?<Button v="ghost" disabled={busy} onClick={()=>void deactivate('customers',c.id,c.isActive)}>{c.isActive?'Deactivate':'Activate'}</Button>:'—'])}/></Card>
    </>}

    {!loading&&catalog&&tab==='suppliers'&&<>
      {canManage&&<Card title="Create supplier"><form onSubmit={submit(()=>apiRequest('/masters/suppliers',{method:'POST',body:JSON.stringify({...supplierForm,gstin:supplierForm.gstin||null,email:supplierForm.email||null,phone:supplierForm.phone||null})}),'Supplier created.')} className="grid gap-3 md:grid-cols-3">
        <Input label="Supplier code" value={supplierForm.code} onChange={e=>setSupplierForm({...supplierForm,code:e.target.value})} required/>
        <Input label="Supplier name" value={supplierForm.name} onChange={e=>setSupplierForm({...supplierForm,name:e.target.value})} required/>
        <Input label="GSTIN" value={supplierForm.gstin} onChange={e=>setSupplierForm({...supplierForm,gstin:e.target.value})}/>
        <Input label="State" value={supplierForm.state} onChange={e=>setSupplierForm({...supplierForm,state:e.target.value})}/>
        <Input label="State code" value={supplierForm.stateCode} onChange={e=>setSupplierForm({...supplierForm,stateCode:e.target.value})}/>
        <Input label="Email" type="email" value={supplierForm.email} onChange={e=>setSupplierForm({...supplierForm,email:e.target.value})}/>
        <Input label="Phone" value={supplierForm.phone} onChange={e=>setSupplierForm({...supplierForm,phone:e.target.value})}/>
        <div className="md:col-span-2"><Input label="Address" value={supplierForm.address} onChange={e=>setSupplierForm({...supplierForm,address:e.target.value})}/></div>
        <div className="md:col-span-3"><Button v="primary" type="submit" disabled={busy}>Create supplier</Button></div>
      </form></Card>}
      <Card title="Supplier directory"><Table head={['Code','Supplier','State','GSTIN','Email','Phone','Status','Action']} rows={catalog.suppliers.map(s=>[s.code,s.name,s.state,s.gstin??'—',s.email??'—',s.phone??'—',<Badge t={s.isActive?'ok':'bad'}>{s.isActive?'Active':'Inactive'}</Badge>,canManage?<Button v="ghost" disabled={busy} onClick={()=>void deactivate('suppliers',s.id,s.isActive)}>{s.isActive?'Deactivate':'Activate'}</Button>:'—'])}/></Card>
    </>}

    {!loading&&catalog&&tab==='prices'&&<>
      {canManage&&<div className="grid gap-4 xl:grid-cols-2">
        <Card title="Create price list"><form onSubmit={submit(()=>apiRequest('/masters/price-lists',{method:'POST',body:JSON.stringify({...priceListForm,validFrom:priceListForm.validFrom||null,validTo:priceListForm.validTo||null})}),'Price list created.')} className="space-y-3">
          <Input label="Code" value={priceListForm.code} onChange={e=>setPriceListForm({...priceListForm,code:e.target.value})} required/>
          <Input label="Name" value={priceListForm.name} onChange={e=>setPriceListForm({...priceListForm,name:e.target.value})} required/>
          <div className="grid gap-3 sm:grid-cols-2"><Input label="Valid from" type="date" value={priceListForm.validFrom} onChange={e=>setPriceListForm({...priceListForm,validFrom:e.target.value})}/><Input label="Valid to" type="date" value={priceListForm.validTo} onChange={e=>setPriceListForm({...priceListForm,validTo:e.target.value})}/></div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={priceListForm.isDefault} onChange={e=>setPriceListForm({...priceListForm,isDefault:e.target.checked})}/> Make this the default price list</label>
          <Button v="primary" type="submit" disabled={busy}>Create price list</Button>
        </form></Card>
        <Card title="Set product price"><form onSubmit={submit(()=>apiRequest(`/masters/price-lists/${priceItemForm.priceListId}/items/${priceItemForm.variantId}`,{method:'PUT',body:JSON.stringify({unitPricePaise:moneyToPaise(priceItemForm.price)})}),'Product price saved.')} className="space-y-3">
          <Select label="Price list" value={priceItemForm.priceListId} onChange={e=>setPriceItemForm({...priceItemForm,priceListId:e.target.value})}>{catalog.priceLists.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</Select>
          <Select label="Product variant" value={priceItemForm.variantId} onChange={e=>setPriceItemForm({...priceItemForm,variantId:e.target.value})}>{catalog.productVariants.map(v=><option key={v.id} value={v.id}>{v.name}</option>)}</Select>
          <Input label="Unit price (₹)" type="number" min="0" step="0.01" value={priceItemForm.price} onChange={e=>setPriceItemForm({...priceItemForm,price:e.target.value})}/>
          <Button v="primary" type="submit" disabled={busy||!priceItemForm.priceListId||!priceItemForm.variantId}>Save product price</Button>
        </form></Card>
      </div>}
      <Card title="Configured price lists"><Table head={['Code','Price list','Default','Validity','Product prices','Status']} rows={catalog.priceLists.map(p=>[p.code,p.name,p.isDefault?<Badge t="ok">Default</Badge>:'—',`${prettyDate(p.validFrom)} – ${prettyDate(p.validTo)}`,p.items.map(x=>`${x.variantName}: ${inr(Number(x.unitPricePaise))}`).join(' · ')||'No prices',<Badge t={p.isActive?'ok':'bad'}>{p.isActive?'Active':'Inactive'}</Badge>])}/></Card>
    </>}
    {!canManage&&<p className="text-xs text-steel">You have read-only access to master data. Only users with the masters:manage permission can create or update records.</p>}
  </div>;
}

export function UnitsPage() {
  const {can}=useAuth();const canManage=can('units:manage');
  const [units,setUnits]=useState<Unit[]>([]);const [conversions,setConversions]=useState<Array<{id:string;fromCode:string;toCode:string;factor:string}>>([]);
  const [loading,setLoading]=useState(true);const [busy,setBusy]=useState(false);const [error,setError]=useState('');const [success,setSuccess]=useState('');
  const [unitForm,setUnitForm]=useState({code:'',label:'',dimension:'count',precision:'0',isBase:false});
  const [conversionForm,setConversionForm]=useState({fromUnitId:'',toUnitId:'',factor:'1'});
  const [testForm,setTestForm]=useState({quantity:'1',fromUnitId:'',toUnitId:''});const [converted,setConverted]=useState<number|null>(null);
  const reload=async()=>{setLoading(true);setError('');try{const result=await apiRequest<{units:Unit[];conversions:Array<{id:string;fromCode:string;toCode:string;factor:string}>}>('/units');setUnits(result.units);setConversions(result.conversions);setConversionForm(o=>({...o,fromUnitId:o.fromUnitId||result.units[0]?.id||'',toUnitId:o.toUnitId||result.units[1]?.id||''}));setTestForm(o=>({...o,fromUnitId:o.fromUnitId||result.units[0]?.id||'',toUnitId:o.toUnitId||result.units[1]?.id||''}));}catch(e){setError((e as Error).message);}finally{setLoading(false);}};
  useEffect(()=>{void reload();},[]);
  const doAction=async(fn:()=>Promise<unknown>,message:string)=>{setBusy(true);setError('');setSuccess('');try{await fn();setSuccess(message);await reload();}catch(e){setError((e as Error).message);}finally{setBusy(false);}};
  return <div className="space-y-4">
    <Card title="Unit & measurement engine"><p className="text-sm text-steel">Every inventory item has a canonical base unit. Quantities are converted before they reach the stock ledger. Conversion is allowed only within the same physical dimension; ForgeIQ never assumes a mass-to-volume density.</p>{error&&<div className="mt-3"><ErrorMessage value={error}/></div>}{success&&<div className="mt-3"><Badge t="ok">{success}</Badge></div>}</Card>
    {canManage&&<div className="grid gap-4 xl:grid-cols-2">
      <Card title="Add unit"><form onSubmit={e=>{e.preventDefault();void doAction(()=>apiRequest('/units',{method:'POST',body:JSON.stringify({code:unitForm.code,label:unitForm.label,dimension:unitForm.dimension,precision:Number(unitForm.precision),isBase:unitForm.isBase})}),'Unit created.');}} className="grid gap-3 sm:grid-cols-2">
        <Input label="Unit code" value={unitForm.code} onChange={e=>setUnitForm({...unitForm,code:e.target.value})} required placeholder="e.g. bag"/>
        <Input label="Label" value={unitForm.label} onChange={e=>setUnitForm({...unitForm,label:e.target.value})} required/>
        <Input label="Dimension" value={unitForm.dimension} onChange={e=>setUnitForm({...unitForm,dimension:e.target.value})} required placeholder="mass / volume / count"/>
        <Input label="Display precision (decimal places)" type="number" min="0" max="8" value={unitForm.precision} onChange={e=>setUnitForm({...unitForm,precision:e.target.value})}/>
        <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" checked={unitForm.isBase} onChange={e=>setUnitForm({...unitForm,isBase:e.target.checked})}/> Mark as base unit for this dimension</label>
        <div className="sm:col-span-2"><Button type="submit" v="primary" disabled={busy}>Add unit</Button></div>
      </form></Card>
      <Card title="Configure conversion"><form onSubmit={e=>{e.preventDefault();void doAction(()=>apiRequest('/units/conversions',{method:'POST',body:JSON.stringify({fromUnitId:conversionForm.fromUnitId,toUnitId:conversionForm.toUnitId,factor:Number(conversionForm.factor)})}),'Conversion saved.');}} className="space-y-3">
        <Select label="From unit" value={conversionForm.fromUnitId} onChange={e=>setConversionForm({...conversionForm,fromUnitId:e.target.value})}>{units.map(u=><option key={u.id} value={u.id}>{u.label} ({u.code}) — {u.dimension}</option>)}</Select>
        <Select label="To unit" value={conversionForm.toUnitId} onChange={e=>setConversionForm({...conversionForm,toUnitId:e.target.value})}>{units.map(u=><option key={u.id} value={u.id}>{u.label} ({u.code}) — {u.dimension}</option>)}</Select>
        <Input label="Factor (1 From = Factor To)" type="number" min="0.000000000001" step="any" value={conversionForm.factor} onChange={e=>setConversionForm({...conversionForm,factor:e.target.value})}/>
        <p className="text-xs text-steel">Example: 1 carton = 20 packets. The API rejects units from different dimensions.</p>
        <Button type="submit" v="primary" disabled={busy||!conversionForm.fromUnitId||!conversionForm.toUnitId}>Save conversion</Button>
      </form></Card>
    </div>}
    <Card title="Unit catalogue">{loading?<p className="text-sm text-steel">Loading units…</p>:<Table head={['Code','Label','Dimension','Precision','Base unit','Status']} rows={units.map(u=>[u.code,u.label,u.dimension,u.precision,u.isBase?<Badge t="ok">Base</Badge>:'—',<Badge t={u.isActive?'ok':'bad'}>{u.isActive?'Active':'Inactive'}</Badge>])}/>}</Card>
    <Card title="Configured conversions"><Table head={['From','To','Factor']} rows={conversions.map(c=>[c.fromCode,c.toCode,`1 ${c.fromCode} = ${Number(c.factor)} ${c.toCode}`])}/></Card>
    <Card title="Test a conversion"><form onSubmit={async e=>{e.preventDefault();setError('');setConverted(null);try{const result=await apiRequest<{convertedQuantity:number}>('/units/convert',{method:'POST',body:JSON.stringify({quantity:Number(testForm.quantity),fromUnitId:testForm.fromUnitId,toUnitId:testForm.toUnitId})});setConverted(result.convertedQuantity);}catch(err){setError((err as Error).message);}}} className="grid gap-3 md:grid-cols-4">
      <Input label="Quantity" type="number" min="0.000001" step="any" value={testForm.quantity} onChange={e=>setTestForm({...testForm,quantity:e.target.value})}/>
      <Select label="From" value={testForm.fromUnitId} onChange={e=>setTestForm({...testForm,fromUnitId:e.target.value})}>{units.map(u=><option key={u.id} value={u.id}>{u.code}</option>)}</Select>
      <Select label="To" value={testForm.toUnitId} onChange={e=>setTestForm({...testForm,toUnitId:e.target.value})}>{units.map(u=><option key={u.id} value={u.id}>{u.code}</option>)}</Select>
      <div className="flex items-end"><Button type="submit" v="primary">Convert</Button></div>
    </form>{converted!==null&&<p className="mt-3 text-sm">Converted quantity: <b>{converted}</b></p>}</Card>
    {!canManage&&<p className="text-xs text-steel">You can inspect units and test conversions. Only users with units:manage can change the catalogue.</p>}
  </div>;
}

interface SettingsPayload {
  settings:{factoryName:string;gstin:string|null;address:string;city:string;state:string;stateCode:string;financialYearStartMonth:number;invoicePrefix:string;nextInvoiceSequence:number;gstRateBps:number;cgstRateBps:number;sgstRateBps:number;igstRateBps:number;varianceTolerancePct:string|number;costingMethod:string;featureFlags:Record<string,boolean>;versionNo:number};
  reorderLevels:Array<{inventoryItemId:string;code:string;name:string;unitCode:string;thresholdQuantity:string}>;
  inventoryItems:Array<{id:string;code:string;name:string;itemType:string}>;
}

export function FactorySettingsPage(){
  const {can}=useAuth();const canManage=can('settings:manage');
  const [data,setData]=useState<SettingsPayload|null>(null);const [history,setHistory]=useState<any[]>([]);const [form,setForm]=useState<any>(null);const [levels,setLevels]=useState<Record<string,string>>({});
  const [reason,setReason]=useState('');const [loading,setLoading]=useState(true);const [busy,setBusy]=useState(false);const [error,setError]=useState('');const [success,setSuccess]=useState('');
  const load=async()=>{setLoading(true);setError('');try{const [payload,versions]=await Promise.all([apiRequest<SettingsPayload>('/settings'),apiRequest<{versions:any[]}>('/settings/history')]);setData(payload);setHistory(versions.versions);const s=payload.settings;setForm({factoryName:s.factoryName,gstin:s.gstin??'',address:s.address,city:s.city,state:s.state,stateCode:s.stateCode,financialYearStartMonth:String(s.financialYearStartMonth),invoicePrefix:s.invoicePrefix,nextInvoiceSequence:String(s.nextInvoiceSequence),gstRate:String(s.gstRateBps/100),cgstRate:String(s.cgstRateBps/100),sgstRate:String(s.sgstRateBps/100),igstRate:String(s.igstRateBps/100),varianceTolerancePct:String(s.varianceTolerancePct),costingMethod:s.costingMethod});setLevels(Object.fromEntries(payload.reorderLevels.map(r=>[r.inventoryItemId,String(r.thresholdQuantity)])));}catch(e){setError((e as Error).message);}finally{setLoading(false);}};
  useEffect(()=>{void load();},[]);
  const save=async(e:FormEvent)=>{e.preventDefault();if(!form||!data)return;setBusy(true);setError('');setSuccess('');try{
    const reorderLevels=Object.entries(levels).map(([inventoryItemId,value])=>({inventoryItemId,thresholdQuantity:Number(value)}));
    const payload={factoryName:form.factoryName,gstin:form.gstin||null,address:form.address,city:form.city,state:form.state,stateCode:form.stateCode,
      financialYearStartMonth:Number(form.financialYearStartMonth),invoicePrefix:form.invoicePrefix,nextInvoiceSequence:Number(form.nextInvoiceSequence),
      gstRateBps:Math.round(Number(form.gstRate)*100),cgstRateBps:Math.round(Number(form.cgstRate)*100),sgstRateBps:Math.round(Number(form.sgstRate)*100),
      igstRateBps:Math.round(Number(form.igstRate)*100),varianceTolerancePct:Number(form.varianceTolerancePct),costingMethod:form.costingMethod,
      featureFlags:data?.settings.featureFlags ?? {},reorderLevels,changeReason:reason||'Factory configuration updated'};
    await apiRequest('/settings',{method:'PUT',body:JSON.stringify(payload)});setSuccess('Factory settings saved as a new configuration version.');setReason('');await load();
  }catch(err){setError((err as Error).message);}finally{setBusy(false);}};
  const set=(key:string,value:string)=>setForm((old:any)=>({...old,[key]:value}));
  return <div className="space-y-4">
    <Card title="Factory settings" right={data?<Badge t="info">Configuration v{data.settings.versionNo}</Badge>:undefined}>
      <p className="text-sm text-steel">Factory identity, tax exercise settings, financial-year numbering, costing policy and variance thresholds. Each save creates a version snapshot; previously posted documents must retain the configuration snapshot used at posting time.</p>
      {error&&<div className="mt-3"><ErrorMessage value={error}/></div>}{success&&<div className="mt-3"><Badge t="ok">{success}</Badge></div>}
      {loading||!form?<p className="mt-3 text-sm text-steel">Loading factory configuration…</p>:<form onSubmit={save} className="mt-4 space-y-5">
        <section><h3 className="mb-3 font-semibold">Factory identity</h3><div className="grid gap-3 md:grid-cols-3"><Input label="Factory name" value={form.factoryName} onChange={e=>set('factoryName',e.target.value)} disabled={!canManage}/><Input label="GSTIN" value={form.gstin} onChange={e=>set('gstin',e.target.value)} disabled={!canManage}/><Input label="City" value={form.city} onChange={e=>set('city',e.target.value)} disabled={!canManage}/><Input label="State" value={form.state} onChange={e=>set('state',e.target.value)} disabled={!canManage}/><Input label="State code" value={form.stateCode} onChange={e=>set('stateCode',e.target.value)} disabled={!canManage}/><div className="md:col-span-3"><Input label="Factory address" value={form.address} onChange={e=>set('address',e.target.value)} disabled={!canManage}/></div></div></section>
        <section className="border-t border-ink/10 pt-4"><h3 className="mb-3 font-semibold">Tax and invoice configuration</h3><div className="grid gap-3 md:grid-cols-3"><Input label="GST rate (%)" type="number" min="0" max="100" step="0.01" value={form.gstRate} onChange={e=>set('gstRate',e.target.value)} disabled={!canManage}/><Input label="CGST (%)" type="number" min="0" max="100" step="0.01" value={form.cgstRate} onChange={e=>set('cgstRate',e.target.value)} disabled={!canManage}/><Input label="SGST (%)" type="number" min="0" max="100" step="0.01" value={form.sgstRate} onChange={e=>set('sgstRate',e.target.value)} disabled={!canManage}/><Input label="IGST (%)" type="number" min="0" max="100" step="0.01" value={form.igstRate} onChange={e=>set('igstRate',e.target.value)} disabled={!canManage}/><Input label="Invoice prefix" value={form.invoicePrefix} onChange={e=>set('invoicePrefix',e.target.value)} disabled={!canManage}/><Input label="Next invoice sequence" type="number" min="1" step="1" value={form.nextInvoiceSequence} onChange={e=>set('nextInvoiceSequence',e.target.value)} disabled={!canManage}/><Select label="Financial year starts in" value={form.financialYearStartMonth} onChange={e=>set('financialYearStartMonth',e.target.value)} disabled={!canManage}>{['January','February','March','April','May','June','July','August','September','October','November','December'].map((m,i)=><option key={m} value={String(i+1)}>{m}</option>)}</Select></div><p className="mt-2 text-xs text-steel">The default exercise configuration is 5% GST, split 2.5% CGST + 2.5% SGST for intra-state sales and 5% IGST for interstate sales. This is a simulation, not government filing integration.</p></section>
        <section className="border-t border-ink/10 pt-4"><h3 className="mb-3 font-semibold">Production and costing policies</h3><div className="grid gap-3 md:grid-cols-2"><Input label="Production variance tolerance (%)" type="number" min="0" max="100" step="0.001" value={form.varianceTolerancePct} onChange={e=>set('varianceTolerancePct',e.target.value)} disabled={!canManage}/><Select label="Material valuation method" value={form.costingMethod} onChange={e=>set('costingMethod',e.target.value)} disabled={!canManage}><option value="weighted_average">Weighted average</option><option value="fifo">FIFO</option><option value="last_purchase_price">Last purchase price</option></Select></div></section>
        <section className="border-t border-ink/10 pt-4"><h3 className="mb-3 font-semibold">Feature flags</h3><div className="grid gap-2 md:grid-cols-2">{[['offlineSalesmanPwa','Offline salesman PWA'],['aiProductionAssistant','AI production assistant'],['aiAuditAssistant','AI audit assistant'],['smartProductionPlanning','Smart production planning']].map(([key,label])=><label key={key} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={Boolean(data?.settings.featureFlags?.[key])} disabled={!canManage} onChange={e=>setData(old=>old?({...old,settings:{...old.settings,featureFlags:{...old.settings.featureFlags,[key]:e.target.checked}}}):old)}/>{label}</label>)}</div><p className="mt-2 text-xs text-steel">Feature flags are stored centrally. They only enable behaviour once the corresponding module is implemented.</p></section>
        <section className="border-t border-ink/10 pt-4"><h3 className="mb-1 font-semibold">Low-stock reorder levels</h3><p className="mb-3 text-xs text-steel">Thresholds are stored in each item's base unit and used by stock alerts.</p><div className="grid gap-3 md:grid-cols-3">{(data?.reorderLevels ?? []).map(row=><Input key={row.inventoryItemId} label={`${row.name} (${row.unitCode})`} type="number" min="0" step="any" value={levels[row.inventoryItemId]??row.thresholdQuantity} disabled={!canManage} onChange={e=>setLevels(old=>({...old,[row.inventoryItemId]:e.target.value}))}/>)}</div></section>
        {canManage&&<section className="border-t border-ink/10 pt-4"><Input label="Change reason (stored in settings history)" value={reason} onChange={e=>setReason(e.target.value)}/><div className="mt-3"><Button v="primary" type="submit" disabled={busy}>{busy?'Saving…':'Save new configuration version'}</Button></div></section>}
      </form>}
    </Card>
    <Card title="Configuration history"><Table head={['Version','Effective from','Changed by','Reason']} rows={history.map(h=>[h.versionNo,new Date(h.effectiveFrom).toLocaleString(),h.changedBy??'System',h.changeReason])}/></Card>
    {!canManage&&<p className="text-xs text-steel">You have read-only access to factory settings.</p>}
  </div>;
}

interface PurchaseLine {id:string;itemId:string;itemCode:string;itemName:string;orderedQuantity:string|number;unitId:string;unitCode:string;unitRatePaise:number;lineTotalPaise:number}
interface Purchase {id:string;purchaseNumber:string;supplierId:string;supplierName:string;supplierInvoiceNumber:string|null;purchaseDate:string;notes:string;status:string;subtotalPaise:number;createdAt:string;postedAt:string|null;lines:PurchaseLine[];receiptId:string|null;receiptNumber:string|null;receiptStatus:string|null}

export function PurchasesPage(){
  const {can}=useAuth();const canCreate=can('purchases:create');const canReceive=can('purchases:receive');const canPost=can('purchases:post');
  const [catalog,setCatalog]=useState<Catalog|null>(null);const [units,setUnits]=useState<Unit[]>([]);const [purchases,setPurchases]=useState<Purchase[]>([]);const [stock,setStock]=useState<any[]>([]);
  const [supplierId,setSupplierId]=useState('');const [supplierInvoiceNumber,setSupplierInvoiceNumber]=useState('');const [purchaseDate,setPurchaseDate]=useState(new Date().toISOString().slice(0,10));const [notes,setNotes]=useState('');
  const [receivingPurchaseId,setReceivingPurchaseId]=useState<string|null>(null);const [receiptQuantities,setReceiptQuantities]=useState<Record<string,string>>({});
  const [lines,setLines]=useState<Array<{inventoryItemId:string;orderedQuantity:string;purchaseUnitId:string;unitRate:string}>>([{inventoryItemId:'',orderedQuantity:'60',purchaseUnitId:'',unitRate:'45'}]);
  const [loading,setLoading]=useState(true);const [busy,setBusy]=useState(false);const [error,setError]=useState('');const [success,setSuccess]=useState('');
  const reload=async()=>{setLoading(true);setError('');try{const [m,u,p,st]=await Promise.all([apiRequest<Catalog>('/masters'),apiRequest<{units:Unit[]}>('/units'),apiRequest<{purchases:Purchase[]}>('/purchases'),apiRequest<{items:any[]}>('/inventory-ledger/summary')]);setCatalog(m);setUnits(u.units);setPurchases(p.purchases);setStock(st.items);setSupplierId(old=>old||m.suppliers.find(s=>s.isActive)?.id||'');setLines(old=>old.map(l=>({...l,inventoryItemId:l.inventoryItemId||m.items.find(i=>['raw_material','packaging'].includes(i.itemType)&&i.isActive)?.id||'',purchaseUnitId:l.purchaseUnitId||m.items.find(i=>i.id===(l.inventoryItemId||m.items.find(x=>['raw_material','packaging'].includes(x.itemType)&&x.isActive)?.id))?.baseUnitId||u.units[0]?.id||''})));}catch(e){setError((e as Error).message);}finally{setLoading(false);}};
  useEffect(()=>{void reload();},[]);
  const activeSuppliers=useMemo(()=>catalog?.suppliers.filter(s=>s.isActive)??[],[catalog]);
  const purchasableItems=useMemo(()=>catalog?.items.filter(i=>i.isActive&&['raw_material','packaging'].includes(i.itemType))??[],[catalog]);
  const runAction=async(fn:()=>Promise<any>,message:string)=>{setBusy(true);setError('');setSuccess('');try{const result=await fn();setSuccess(message);await reload();return result;}catch(e){setError((e as Error).message);return null;}finally{setBusy(false);}};
  const create=async(e:FormEvent)=>{e.preventDefault();if(lines.some(l=>!l.inventoryItemId||!l.purchaseUnitId))return setError('Select an inventory item and purchase unit for every line.');
    await runAction(()=>apiRequest('/purchases',{method:'POST',body:JSON.stringify({supplierId,supplierInvoiceNumber:supplierInvoiceNumber||null,purchaseDate,notes,lines:lines.map(l=>({inventoryItemId:l.inventoryItemId,orderedQuantity:Number(l.orderedQuantity),purchaseUnitId:l.purchaseUnitId,unitRatePaise:moneyToPaise(l.unitRate)}))})}),'Draft purchase created. Stock has not changed.');
  };
  const beginReceive=(p:Purchase)=>{setReceivingPurchaseId(p.id);setReceiptQuantities(Object.fromEntries(p.lines.map(line=>[line.id,String(line.orderedQuantity)])));setError('');setSuccess('');};
  const receive=async(p:Purchase)=>{
    const invalid=p.lines.find(line=>!Number.isFinite(Number(receiptQuantities[line.id]))||Number(receiptQuantities[line.id])<=0);
    if(invalid){setError(`Enter a positive received quantity for ${invalid.itemName}.`);return;}
    const result=await runAction(()=>apiRequest(`/purchases/${p.id}/receive`,{method:'POST',body:JSON.stringify({notes:'Goods receipt recorded after physical quantity verification.',lines:p.lines.map(line=>({purchaseLineId:line.id,receivedQuantity:Number(receiptQuantities[line.id]),receivedUnitId:line.unitId}))})}),`Goods receipt recorded for ${p.purchaseNumber}. Stock has not changed until posting.`);
    if(result)setReceivingPurchaseId(null);
  };
  const post=async(p:Purchase)=>runAction(()=>apiRequest(`/purchases/${p.id}/post`,{method:'POST'}),`${p.purchaseNumber} posted. Stock ledger movements created.`);
  const addLine=()=>setLines(old=>[...old,{inventoryItemId:purchasableItems[0]?.id??'',orderedQuantity:'1',purchaseUnitId:purchasableItems[0]?.baseUnitId??units[0]?.id??'',unitRate:'0'}]);
  return <div className="space-y-4">
    <Card title="Purchase management"><p className="text-sm text-steel">Create a supplier purchase, record the physical goods receipt, then post it. Draft and received purchases do not increase inventory. Posting creates source-linked, append-only stock movements in one database transaction.</p>{error&&<div className="mt-3"><ErrorMessage value={error}/></div>}{success&&<div className="mt-3"><Badge t="ok">{success}</Badge></div>}</Card>
    {canCreate&&catalog&&<Card title="Create purchase draft"><form onSubmit={create} className="space-y-4">
      <div className="grid gap-3 md:grid-cols-3"><Select label="Supplier" value={supplierId} onChange={e=>setSupplierId(e.target.value)} required><option value="">Select supplier</option>{activeSuppliers.map(s=><option key={s.id} value={s.id}>{s.name} ({s.code})</option>)}</Select><Input label="Supplier invoice / document no." value={supplierInvoiceNumber} onChange={e=>setSupplierInvoiceNumber(e.target.value)}/><Input label="Purchase date" type="date" value={purchaseDate} onChange={e=>setPurchaseDate(e.target.value)} required/></div>
      <div className="space-y-3">{lines.map((line,i)=>{const selected=purchasableItems.find(item=>item.id===line.inventoryItemId);const compatibleUnits=units.filter(u=>u.dimension===units.find(x=>x.id===selected?.baseUnitId)?.dimension);return <div key={i} className="grid gap-3 rounded-lg border border-ink/10 p-3 md:grid-cols-[2fr_1fr_1fr_1fr_auto]">
        <Select label={`Item ${i+1}`} value={line.inventoryItemId} onChange={e=>{const item=purchasableItems.find(x=>x.id===e.target.value);setLines(old=>old.map((x,j)=>j===i?{...x,inventoryItemId:e.target.value,purchaseUnitId:item?.baseUnitId??''}:x));}}><option value="">Select item</option>{purchasableItems.map(item=><option key={item.id} value={item.id}>{item.name} ({item.code})</option>)}</Select>
        <Input label="Quantity" type="number" min="0.000001" step="any" value={line.orderedQuantity} onChange={e=>setLines(old=>old.map((x,j)=>j===i?{...x,orderedQuantity:e.target.value}:x))}/>
        <Select label="Purchase unit" value={line.purchaseUnitId} onChange={e=>setLines(old=>old.map((x,j)=>j===i?{...x,purchaseUnitId:e.target.value}:x))}>{compatibleUnits.map(u=><option key={u.id} value={u.id}>{u.code}</option>)}</Select>
        <Input label="Rate (₹ per unit)" type="number" min="0" step="0.01" value={line.unitRate} onChange={e=>setLines(old=>old.map((x,j)=>j===i?{...x,unitRate:e.target.value}:x))}/>
        <div className="flex items-end"><Button type="button" v="ghost" disabled={lines.length===1} onClick={()=>setLines(old=>old.filter((_,j)=>j!==i))}>Remove</Button></div>
      </div>;})}</div>
      <div className="flex flex-wrap items-center justify-between gap-3"><Button type="button" v="ghost" onClick={addLine}>Add purchase line</Button><div className="flex items-center gap-3"><Input label="Notes" value={notes} onChange={e=>setNotes(e.target.value)}/><Button type="submit" v="primary" disabled={busy||!supplierId}>Save draft purchase</Button></div></div>
    </form></Card>}
    <Card title="Purchases and goods receipts" right={<Button v="ghost" onClick={()=>void reload()}>Refresh</Button>}>
      {loading?<p className="text-sm text-steel">Loading purchases…</p>:purchases.length===0?<p className="text-sm text-steel">No purchases recorded yet.</p>:<div className="space-y-3">{purchases.map(p=><div key={p.id} className="rounded-lg border border-ink/10 p-3">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><div className="font-semibold">{p.purchaseNumber} · {p.supplierName}</div><div className="text-xs text-steel">{prettyDate(p.purchaseDate)} · Supplier doc: {p.supplierInvoiceNumber??'—'}</div>{p.receiptNumber&&<div className="text-xs text-steel">Receipt {p.receiptNumber}</div>}</div><div className="flex items-center gap-2"><Badge t={p.status==='posted'?'ok':p.status==='received'?'warn':'info'}>{p.status}</Badge><b>{inr(Number(p.subtotalPaise))}</b></div></div>
        <div className="mt-3"><Table head={['Item','Ordered quantity','Rate','Line total']} rows={p.lines.map(l=>[l.itemName,`${Number(l.orderedQuantity)} ${l.unitCode}`,inr(Number(l.unitRatePaise)),inr(Number(l.lineTotalPaise))])}/></div>
        {p.status==='draft'&&canReceive&&receivingPurchaseId===p.id&&<div className="mt-4 rounded-lg border border-ink/10 bg-paper/60 p-3">
          <h3 className="font-semibold">Verify physical receipt</h3>
          <p className="mb-3 text-xs text-steel">Enter the quantity actually received for each line. Quantities are recorded in the purchase unit; the API converts them to the inventory item's base unit.</p>
          <div className="space-y-3">{p.lines.map(line=><div key={line.id} className="grid items-end gap-3 md:grid-cols-[2fr_1fr_1fr]">
            <div><div className="text-sm font-medium">{line.itemName}</div><div className="text-xs text-steel">Ordered: {Number(line.orderedQuantity)} {line.unitCode}</div></div>
            <Input label={`Actual received (${line.unitCode})`} type="number" min="0.000001" step="any" value={receiptQuantities[line.id]??''} onChange={e=>setReceiptQuantities(old=>({...old,[line.id]:e.target.value}))}/>
            <div className="pb-2 text-xs text-steel">Cannot exceed ordered quantity</div>
          </div>)}</div>
          <div className="mt-3 flex flex-wrap gap-2"><Button v="primary" disabled={busy} onClick={()=>void receive(p)}>Confirm goods receipt</Button><Button v="ghost" disabled={busy} onClick={()=>setReceivingPurchaseId(null)}>Cancel</Button></div>
          <p className="mt-2 text-xs text-steel">Current scope supports one goods receipt per purchase. Short-received quantities are recorded, but remaining backorders are not tracked yet.</p>
        </div>}
        <div className="mt-3 flex flex-wrap gap-2">{p.status==='draft'&&canReceive&&<Button disabled={busy} onClick={()=>receivingPurchaseId===p.id?setReceivingPurchaseId(null):beginReceive(p)}>{receivingPurchaseId===p.id?'Close receipt form':'Record goods receipt'}</Button>}{p.status==='received'&&canPost&&<Button v="primary" disabled={busy} onClick={()=>void post(p)}>Post receipt to stock</Button>}{p.status==='draft'&&<span className="self-center text-xs text-steel">Draft only — stock has not changed.</span>}{p.status==='received'&&<span className="self-center text-xs text-steel">Goods received — awaiting stock posting.</span>}{p.status==='posted'&&<span className="self-center text-xs text-emerald-700">Posted {p.postedAt?new Date(p.postedAt).toLocaleString():''} — ledger updated.</span>}</div>
      </div>)}</div>}
    </Card>
    <Card title="Stock balances from the database ledger"><p className="mb-3 text-xs text-steel">Balances are calculated from the append-only stock_movements table, not editable quantity fields.</p><Table head={['Item','Type','On hand','Base unit']} rows={stock.map(item=>[item.name,item.itemType.replace('_',' '),Number(item.onHand).toLocaleString(),item.baseUnitCode])}/></Card>
    {!canCreate&&<p className="text-xs text-steel">You have read-only purchase access. A user with purchases:create / receive / post permissions must process purchases.</p>}
  </div>;
}
