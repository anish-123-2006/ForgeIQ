// Pure, deterministic business rules. Money = integer paise. Stock = append-only ledger.
export type Role='salesman'|'admin'|'production'|'auditor'|'owner';
export const ITEMS:Record<string,{n:string;u:string;rate:number;kind:string}>={
 flour:{n:'Flour',u:'kg',rate:4500,kind:'Raw'},oil:{n:'Cooking oil',u:'L',rate:14000,kind:'Raw'},spice:{n:'Salt & spice mix',u:'kg',rate:20000,kind:'Raw'},
 pouch:{n:'200 g pouch',u:'pc',rate:250,kind:'Packaging'},carton:{n:'Carton (20 pkts)',u:'pc',rate:1500,kind:'Packaging'},fg:{n:'Murukku 200 g',u:'pkt',rate:5000,kind:'Finished'}};
export const BOM={version:'v1',flour:40,oil:10,spice:1.2,pouch:200,carton:10,out:200,perCarton:20};
export const CUST:Record<string,{n:string;st:string;t:string}>={A:{n:'Retailer A',st:'Tamil Nadu',t:'Retailer'},B:{n:'Distributor B',st:'Karnataka',t:'Distributor'}};
export const PERM:Record<string,Role[]>={order:['salesman','admin'],process:['admin'],purchase:['admin','production'],run:['production'],pay:['admin'],overhead:['production','admin'],settings:['owner','admin'],reason:['production'],ack:['owner']};
export interface Mov{id:string;item:string;qty:number;type:string;ref:string;by:string}
export interface Run{id:string;good:number;damaged:number;cartons:number;oil:number;flour:number;spice:number;yv:number;ov:number;tol:number;wavg:number;labour:number;gas:number}
export interface Exc{id:string;run:string;kind:string;detail:string;status:'open'|'explained'|'acknowledged';reason?:string}
export interface Order{id:string;cust:string;qty:number;by:string;status:'submitted'|'approved'|'invoiced'|'dispatched';shortage:number;inv?:string;uuid?:string}
export interface Inv{id:string;order:string;cust:string;taxable:number;cgst:number;sgst:number;igst:number;total:number;paid:number}
export interface S{mov:Mov[];purchases:{id:string;qty:number;rate:number}[];runs:Run[];exc:Exc[];orders:Order[];invs:Inv[];pays:{id:string;inv:string;amt:number}[];audit:{n:number;by:string;act:string;ref:string}[];queue:{uuid:string;cust:string;qty:number;st:string;by:string}[];online:boolean;tol:number;reorder:Record<string,number>}
const OPEN:Record<string,number>={flour:100,oil:30,spice:5,pouch:500,carton:30,fg:50};
export const seed=():S=>({mov:Object.entries(OPEN).map(([item,qty],i)=>({id:'MV-'+String(i+1).padStart(4,'0'),item,qty,type:'Opening',ref:'OPENING',by:'system'})),purchases:[],runs:[],exc:[],orders:[],invs:[],pays:[],audit:[],queue:[],online:true,tol:3,reorder:{flour:80,oil:15,spice:2,pouch:250,carton:20}});
export const bal=(s:S,i:string)=>Math.round(s.mov.filter(m=>m.item===i).reduce((a,m)=>a+m.qty,0)*1000)/1000;
const mv=(s:S,rows:[string,number,string,string][],by:string):S=>({...s,mov:[...s.mov,...rows.map(([item,qty,type,ref],i)=>({id:'MV-'+String(s.mov.length+i+1).padStart(4,'0'),item,qty,type,ref,by}))]});
const log=(s:S,by:string,act:string,ref:string):S=>({...s,audit:[...s.audit,{n:s.audit.length+1,by,act,ref}]});
export const wavg=(s:S)=>{const q=100+s.purchases.reduce((a,p)=>a+p.qty,0);return (100*4200+s.purchases.reduce((a,p)=>a+p.qty*p.rate,0))/q;};
export const buyFlour=(s:S,qty:number,rate:number,by='admin'):S=>{if(qty<=0||rate<=0)throw new Error('Quantity and rate must be positive');const id='PUR-'+String(s.purchases.length+1).padStart(4,'0');
 return log(mv({...s,purchases:[...s.purchases,{id,qty,rate}]},[['flour',qty,'Purchase receipt',id]],by),by,'Posted purchase receipt',id);};
export const postRun=(s:S,x:{flour:number;oil:number;spice:number;good:number;damaged:number;cartons:number},by='production'):S=>{
 const need:[string,number][]=[['flour',x.flour],['oil',x.oil],['spice',x.spice],['pouch',x.good+x.damaged],['carton',x.cartons]];
 for(const[i,q]of need)if(bal(s,i)<q)throw new Error(`Not enough ${ITEMS[i].n}: have ${bal(s,i)}, need ${q}`);
 const id='RUN-'+String(s.runs.length+1).padStart(4,'0');const yv=(x.good-BOM.out)/BOM.out*100,ov=(x.oil-BOM.oil)/BOM.oil*100;
 const run:Run={id,...x,yv,ov,tol:s.tol,wavg:wavg(s),labour:0,gas:0};const ex:Exc[]=[];
 const add=(kind:string,detail:string)=>ex.push({id:'EXC-'+String(s.exc.length+ex.length+1).padStart(4,'0'),run:id,kind,detail,status:'open'});
 if(Math.abs(yv)>s.tol)add('Yield variance',`Expected ${BOM.out}, good ${x.good} (${yv.toFixed(1)}%) vs tolerance ±${s.tol}%`);
 if(Math.abs(ov)>s.tol)add('Oil consumption',`Standard ${BOM.oil} L, actual ${x.oil} L (${ov>0?'+':''}${ov.toFixed(1)}%) vs tolerance ±${s.tol}%`);
 if(x.cartons*BOM.perCarton<x.good)add('Packaging capacity',`${x.cartons} cartons hold ${x.cartons*BOM.perCarton} packets but ${x.good} were produced (${x.good-x.cartons*BOM.perCarton} over capacity). Benchmark input preserved.`);
 const n=mv({...s,runs:[...s.runs,run],exc:[...s.exc,...ex]},[['flour',-x.flour,'Production issue',id],['oil',-x.oil,'Production issue',id],['spice',-x.spice,'Production issue',id],['pouch',-(x.good+x.damaged),'Production issue',id],['carton',-x.cartons,'Production issue',id],['fg',x.good,'Production output',id]],by);
 return log(n,by,'Posted production run',id);};
export const overhead=(s:S,id:string,labour:number,gas:number):S=>({...log(s,'production','Added overhead',id),runs:s.runs.map(r=>r.id===id?{...r,labour,gas}:r)});
export const cost=(r:Run)=>{const l=[['Flour (weighted avg)',Math.round(r.wavg*r.flour)],['Cooking oil',Math.round(r.oil*14000)],['Spice mix',Math.round(r.spice*20000)],['Pouches (good + damaged)',(r.good+r.damaged)*250],['Cartons',r.cartons*1500],['Labour',r.labour],['Gas & power',r.gas]] as [string,number][];const total=l.reduce((a,x)=>a+x[1],0);return{lines:l,total,cpp:r.good?total/r.good:0};};
export const placeOrder=(s:S,cust:string,qty:number,by:string,uuid?:string):S=>{if(qty<=0)throw new Error('Quantity must be positive');if(uuid&&s.orders.some(o=>o.uuid===uuid))return s;
 const id='SO-'+String(s.orders.length+1).padStart(4,'0');return log({...s,orders:[...s.orders,{id,cust,qty,by,status:'submitted',shortage:Math.max(0,qty-bal(s,'fg')),uuid}]},by,'Submitted order',id);};
export const advance=(s:S,id:string):S=>{const o=s.orders.find(x=>x.id===id)!;
 if(o.status==='submitted'){const a=bal(s,'fg');if(a<o.qty)throw new Error(`Shortage of ${o.qty-a} packets: ${a} available, ${o.qty} requested`);return log({...s,orders:s.orders.map(x=>x.id===id?{...x,status:'approved'}:x)},'admin','Approved order',id);}
 if(o.status==='approved'){const taxable=o.qty*ITEMS.fg.rate,tax=taxable*0.05,intra=CUST[o.cust].st==='Tamil Nadu';const iid='INV/26-27/'+String(s.invs.length+1).padStart(4,'0');
  const inv:Inv={id:iid,order:id,cust:o.cust,taxable,cgst:intra?tax/2:0,sgst:intra?tax/2:0,igst:intra?0:tax,total:taxable+tax,paid:0};
  return log({...s,invs:[...s.invs,inv],orders:s.orders.map(x=>x.id===id?{...x,status:'invoiced',inv:iid}:x)},'admin','Generated invoice',iid);}
 if(o.status==='invoiced'){if(bal(s,'fg')<o.qty)throw new Error('Not enough finished goods to dispatch');return log(mv({...s,orders:s.orders.map(x=>x.id===id?{...x,status:'dispatched'}:x)},[['fg',-o.qty,'Dispatch',o.inv!]],'admin'),'admin','Recorded dispatch',o.inv!);}
 return s;};
export const pay=(s:S,inv:string,amt:number):S=>{const i=s.invs.find(x=>x.id===inv)!;if(amt<=0||amt>i.total-i.paid)throw new Error('Payment must be between 0 and the outstanding amount');const id='PAY-'+String(s.pays.length+1).padStart(4,'0');
 return log({...s,pays:[...s.pays,{id,inv,amt}],invs:s.invs.map(x=>x.id===inv?{...x,paid:x.paid+amt}:x)},'admin','Recorded payment',id);};
export const setExc=(s:S,id:string,p:Partial<Exc>,by:string):S=>({...log(s,by,'Updated exception',id),exc:s.exc.map(e=>e.id===id?{...e,...p}:e)});
export const sync=(s:S):S=>{let n=s;for(const q of s.queue.filter(q=>q.st==='pending'))n=placeOrder(n,q.cust,q.qty,q.by,q.uuid);return{...n,queue:n.queue.map(q=>({...q,st:'synced'}))};};
// Mandatory NIT benchmark, executed through the same services as the UI.
export const benchmark=():S=>{let s=seed();s=buyFlour(s,60,4500);s=postRun(s,{flour:40,oil:10.5,spice:1.2,good:188,damaged:6,cartons:9});
 s=placeOrder(s,'A',150,'salesman');for(let i=0;i<3;i++)s=advance(s,'SO-0001');s=placeOrder(s,'B',120,'salesman');
 s=pay(s,s.invs[0].id,400000);s=overhead(s,'RUN-0001',120000,60000);return s;};
export const checks=(s:S)=>{const r=s.runs[0],i=s.invs[0],c=cost(r);return[
 ['Flour closing (kg)',120,bal(s,'flour')],['Oil closing (L)',19.5,bal(s,'oil')],['Pouches closing',306,bal(s,'pouch')],['Finished goods after dispatch',88,bal(s,'fg')],
 ['Yield variance %',-6,r.yv],['Oil variance %',5,r.ov],['Invoice total (paise)',787500,i.total],['CGST (paise)',18750,i.cgst],['Retailer A outstanding (paise)',387500,i.total-i.paid],
 ['Distributor B shortage',32,s.orders[1].shortage],['Cost per packet (₹)',31.14,Math.round(c.cpp)/100]] as [string,number,number][];};
