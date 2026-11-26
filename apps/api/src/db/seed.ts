import { and, eq, notInArray } from 'drizzle-orm';
import { db, pool, closeDatabase } from './index.js';
import { permissions, rolePermissions, roles } from './schema.js';
import { PERMISSION_DEFINITIONS, ROLE_DEFINITIONS, ROLE_PERMISSIONS } from '../modules/auth/permissions.js';

async function seedUnitsAndMasterData() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const unitSeeds = [
      ['kg','Kilogram','mass',3,true], ['g','Gram','mass',3,false],
      ['L','Litre','volume',3,true], ['ml','Millilitre','volume',3,false],
      ['pc','Piece','count',0,true], ['pkt','Packet','count',0,false], ['carton','Carton (20 packets)','count',0,false],
    ] as const;
    for (const [code,label,dimension,precision,isBase] of unitSeeds) {
      await client.query(`INSERT INTO units(code,label,dimension,precision,is_base) VALUES($1,$2,$3,$4,$5)
        ON CONFLICT(code) DO UPDATE SET label=EXCLUDED.label,dimension=EXCLUDED.dimension,precision=EXCLUDED.precision,is_base=EXCLUDED.is_base,updated_at=now()`,
      [code,label,dimension,precision,isBase]);
    }
    const unitRows = await client.query('SELECT id,code FROM units');
    const unitId = new Map<string,string>();
    for (const row of unitRows.rows) unitId.set(String(row.code), String(row.id));
    const conversions = [['g','kg',0.001],['ml','L',0.001],['pkt','pc',1],['carton','pc',1],['carton','pkt',20]] as const;
    for (const [from,to,factor] of conversions) {
      await client.query(`INSERT INTO unit_conversions(from_unit_id,to_unit_id,factor) VALUES($1,$2,$3)
        ON CONFLICT(from_unit_id,to_unit_id) DO UPDATE SET factor=EXCLUDED.factor,updated_at=now()`,
      [unitId.get(from),unitId.get(to),factor]);
    }

    const itemSeeds = [
      ['FLOUR','Flour','raw_material','kg',4200,'Opening stock — benchmark'],
      ['COOKING-OIL','Cooking oil','raw_material','L',14000,'Opening stock — benchmark'],
      ['SPICE-MIX','Salt & spice mix','raw_material','kg',20000,'Opening stock — benchmark'],
      ['POUCH-200G','200 g pouch','packaging','pc',250,'Opening stock — benchmark'],
      ['CARTON-20','Carton (20 packets)','packaging','pc',1500,'Opening stock — benchmark'],
      ['MURUKKU-200G','Murukku 200 g','finished_good','pkt',null,'Finished-goods stock — benchmark'],
    ] as const;
    const itemIds = new Map<string,string>();
    for (const [code,name,type,baseUnit,cost,description] of itemSeeds) {
      await client.query(`INSERT INTO inventory_items(code,name,item_type,base_unit_id,standard_cost_paise,description)
        VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(code) DO NOTHING`,[code,name,type,unitId.get(baseUnit),cost,description]);
      const row=await client.query('SELECT id FROM inventory_items WHERE code=$1',[code]);
      itemIds.set(code,row.rows[0].id);
    }

    await client.query(`INSERT INTO product_families(code,name,category,description) VALUES('MURUKKU','Murukku','Snacks','Murukku snack product family')
      ON CONFLICT(code) DO NOTHING`);
    const family=await client.query("SELECT id FROM product_families WHERE code='MURUKKU'");
    await client.query(`INSERT INTO product_variants(family_id,inventory_item_id,code,name,pack_weight_g,selling_price_paise,hsn_code,gst_rate_bps)
      VALUES($1,$2,'MURUKKU-200G','Murukku 200 g',200,5000,'',500) ON CONFLICT(code) DO NOTHING`,[family.rows[0].id,itemIds.get('MURUKKU-200G')]);

    const customers=[['RETAILER-A','Retailer A','retailer','Tamil Nadu','33'],['DISTRIBUTOR-B','Distributor B','distributor','Karnataka','29']] as const;
    for(const [code,name,type,state,stateCode] of customers){
      await client.query(`INSERT INTO customers(code,name,customer_type,state,state_code) VALUES($1,$2,$3,$4,$5) ON CONFLICT(code) DO NOTHING`,[code,name,type,state,stateCode]);
    }
    await client.query(`INSERT INTO suppliers(code,name,state,state_code,address) VALUES('BENCHMARK-SUPPLIER','Benchmark Supplier','Tamil Nadu','33','Demo supplier record for the benchmark') ON CONFLICT(code) DO NOTHING`);

    await client.query(`INSERT INTO price_lists(code,name,is_default) VALUES('DEFAULT-WHOLESALE','Default wholesale price list',true) ON CONFLICT(code) DO NOTHING`);
    const list=await client.query("SELECT id FROM price_lists WHERE code='DEFAULT-WHOLESALE'");
    const variant=await client.query("SELECT id FROM product_variants WHERE code='MURUKKU-200G'");
    await client.query(`INSERT INTO price_list_items(price_list_id,product_variant_id,unit_price_paise) VALUES($1,$2,5000)
      ON CONFLICT(price_list_id,product_variant_id) DO NOTHING`,[list.rows[0].id,variant.rows[0].id]);
    // Seed the benchmark BOM once. Posted runs will snapshot this active version.
    await client.query(`INSERT INTO bom_headers(code,name,product_variant_id,description)
      VALUES('MURUKKU-200G-BOM','Murukku 200 g standard BOM',$1,'Mandatory benchmark recipe') ON CONFLICT(product_variant_id) DO NOTHING`,[variant.rows[0].id]);
    const bomHeader=await client.query("SELECT id FROM bom_headers WHERE product_variant_id=$1",[variant.rows[0].id]);
    await client.query(`INSERT INTO bom_versions(bom_header_id,version_no,status,batch_quantity,expected_good_output,effective_from,notes)
      VALUES($1,1,'draft',1,200,'2026-01-01','Benchmark BOM v1') ON CONFLICT(bom_header_id,version_no) DO NOTHING`,[bomHeader.rows[0].id]);
    const bomVersion=await client.query('SELECT id FROM bom_versions WHERE bom_header_id=$1 AND version_no=1',[bomHeader.rows[0].id]);
    const bomLines=[['FLOUR',40,'kg','material'],['COOKING-OIL',10,'L','material'],['SPICE-MIX',1.2,'kg','material'],
      ['POUCH-200G',200,'pc','packaging'],['CARTON-20',10,'carton','packaging']] as const;
    for(let index=0;index<bomLines.length;index++){
      const [code,qty,unit,type]=bomLines[index]!;
      await client.query(`INSERT INTO bom_components(bom_version_id,line_no,inventory_item_id,quantity,unit_id,component_type)
        VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(bom_version_id,inventory_item_id) DO NOTHING`,
        [bomVersion.rows[0].id,index+1,itemIds.get(code),qty,unitId.get(unit),type]);
    }
    await client.query(`UPDATE bom_versions SET status='active',activated_at=COALESCE(activated_at,now()),effective_from=COALESCE(effective_from,'2026-01-01') WHERE id=$1 AND status='draft'`,[bomVersion.rows[0].id]);
    const customerRows=await client.query("SELECT id FROM customers WHERE code IN ('RETAILER-A','DISTRIBUTOR-B')");
    for(const customer of customerRows.rows){
      const assignment=await client.query(`SELECT id FROM customer_price_lists WHERE customer_id=$1 AND valid_from='2026-01-01'`,[customer.id]);
      if(!assignment.rowCount) await client.query(`INSERT INTO customer_price_lists(customer_id,price_list_id,valid_from) VALUES($1,$2,'2026-01-01')`,[customer.id,list.rows[0].id]);
    }

    await client.query(`INSERT INTO factory_settings(id,factory_name,state,state_code,gst_rate_bps,cgst_rate_bps,sgst_rate_bps,igst_rate_bps,variance_tolerance_pct,costing_method)
      VALUES(1,'ForgeIQ Benchmark Factory','Tamil Nadu','33',500,250,250,500,3,'weighted_average') ON CONFLICT(id) DO NOTHING`);

    const opening=[['FLOUR',100,'kg'],['COOKING-OIL',30,'L'],['SPICE-MIX',5,'kg'],['POUCH-200G',500,'pc'],['CARTON-20',30,'pc'],['MURUKKU-200G',50,'pkt']] as const;
    for(const [code,qty,baseUnit] of opening){
      const itemId=itemIds.get(code)!;
      await client.query(`INSERT INTO stock_movements(inventory_item_id,movement_type,quantity_base,base_unit_id,source_type,source_id,source_line_id,note)
        VALUES($1,'opening',$2,$3,'opening_balance','BENCHMARK-OPENING',$4,'Mandatory NIT benchmark opening balance')
        ON CONFLICT(source_type,source_id,source_line_id,movement_type) DO NOTHING`,[itemId,qty,unitId.get(baseUnit),itemId]);
    }

    const reorder=[['FLOUR',80],['COOKING-OIL',15],['SPICE-MIX',2],['POUCH-200G',250],['CARTON-20',20],['MURUKKU-200G',20]] as const;
    for(const [code,qty] of reorder){
      await client.query(`INSERT INTO stock_reorder_levels(inventory_item_id,threshold_quantity) VALUES($1,$2)
        ON CONFLICT(inventory_item_id) DO NOTHING`,[itemIds.get(code),qty]);
    }

    const setting=await client.query('SELECT * FROM factory_settings WHERE id=1');
    const hasVersion=await client.query('SELECT 1 FROM factory_setting_versions WHERE version_no=1');
    if(!hasVersion.rowCount) await client.query(`INSERT INTO factory_setting_versions(version_no,snapshot,change_reason)
      VALUES(1,$1::jsonb,'Initial benchmark factory configuration')`,[JSON.stringify(setting.rows[0])]);
    await client.query('COMMIT');
    process.stdout.write('ForgeIQ units, master data, default settings and benchmark opening stock seeded.\n');
  } catch(error){await client.query('ROLLBACK');throw error;} finally{client.release();}
}

try {
  for (const [key, definition] of Object.entries(ROLE_DEFINITIONS)) {
    await db.insert(roles).values({ key, label: definition.label, description: definition.description }).onConflictDoNothing();
  }
  for (const [key, description] of Object.entries(PERMISSION_DEFINITIONS)) {
    await db.insert(permissions).values({ key, description }).onConflictDoNothing();
  }
  const roleRows = await db.select({ id: roles.id, key: roles.key }).from(roles);
  const roleIdByKey = new Map(roleRows.map((role) => [role.key, role.id]));
  for (const [roleKey, permissionKeys] of Object.entries(ROLE_PERMISSIONS)) {
    const roleId = roleIdByKey.get(roleKey);
    if (!roleId) throw new Error(`Missing role seed: ${roleKey}`);
    await db.delete(rolePermissions).where(and(eq(rolePermissions.roleId, roleId), notInArray(rolePermissions.permissionKey, permissionKeys)));
    for (const permissionKey of permissionKeys) {
      await db.insert(rolePermissions).values({ roleId, permissionKey }).onConflictDoNothing();
    }
  }
  await seedUnitsAndMasterData();
  process.stdout.write('ForgeIQ roles and permissions seeded.\n');
} catch (error) {
  process.stderr.write(`Seeding failed: ${(error as Error).message}\n`);
  process.exitCode = 1;
} finally {
  await closeDatabase();
}
