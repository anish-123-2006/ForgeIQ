import { pool } from '../../db/index.js';

function httpError(message: string, status = 400) { return Object.assign(new Error(message), { status }); }

export async function getMasterCatalog() {
  const [items, families, variants, customers, suppliers, priceLists] = await Promise.all([
    pool.query(`SELECT i.id,i.code,i.name,i.item_type AS "itemType",i.description,i.standard_cost_paise AS "standardCostPaise",
      i.track_stock AS "trackStock",i.is_active AS "isActive",i.base_unit_id AS "baseUnitId",u.code AS "baseUnitCode",u.label AS "baseUnitLabel",
      COALESCE(SUM(sm.quantity_base),0)::text AS "onHand"
      FROM inventory_items i JOIN units u ON u.id=i.base_unit_id
      LEFT JOIN stock_movements sm ON sm.inventory_item_id=i.id
      GROUP BY i.id,u.code,u.label ORDER BY i.item_type,i.name`),
    pool.query(`SELECT id,code,name,category,description,is_active AS "isActive" FROM product_families ORDER BY name`),
    pool.query(`SELECT v.id,v.code,v.name,v.family_id AS "familyId",f.name AS "familyName",v.inventory_item_id AS "inventoryItemId",
      i.code AS "inventoryItemCode",v.pack_weight_g AS "packWeightG",v.selling_price_paise AS "sellingPricePaise",
      v.hsn_code AS "hsnCode",v.gst_rate_bps AS "gstRateBps",v.is_active AS "isActive"
      FROM product_variants v JOIN product_families f ON f.id=v.family_id JOIN inventory_items i ON i.id=v.inventory_item_id ORDER BY f.name,v.pack_weight_g`),
    pool.query(`SELECT c.id,c.code,c.name,c.customer_type AS "customerType",c.gstin,c.state,c.state_code AS "stateCode",c.email,c.phone,
      c.billing_address AS "billingAddress",c.credit_limit_paise AS "creditLimitPaise",c.is_active AS "isActive",
      cpl.price_list_id AS "activePriceListId",pl.name AS "activePriceListName" FROM customers c
      LEFT JOIN LATERAL (SELECT customer_price_lists.price_list_id FROM customer_price_lists
        WHERE customer_price_lists.customer_id=c.id AND customer_price_lists.valid_from<=CURRENT_DATE
        AND (customer_price_lists.valid_to IS NULL OR customer_price_lists.valid_to>=CURRENT_DATE)
        ORDER BY customer_price_lists.valid_from DESC LIMIT 1) cpl ON true
      LEFT JOIN price_lists pl ON pl.id=cpl.price_list_id ORDER BY c.name`),
    pool.query(`SELECT id,code,name,gstin,state,state_code AS "stateCode",email,phone,address,is_active AS "isActive" FROM suppliers ORDER BY name`),
    pool.query(`SELECT p.id,p.code,p.name,p.currency,p.valid_from AS "validFrom",p.valid_to AS "validTo",p.is_default AS "isDefault",p.is_active AS "isActive",
      COALESCE(json_agg(json_build_object('variantId',v.id,'variantName',v.name,'unitPricePaise',pli.unit_price_paise)) FILTER (WHERE pli.id IS NOT NULL),'[]'::json) AS items
      FROM price_lists p LEFT JOIN price_list_items pli ON pli.price_list_id=p.id LEFT JOIN product_variants v ON v.id=pli.product_variant_id
      GROUP BY p.id ORDER BY p.name`),
  ]);
  return {
    items: items.rows,
    productFamilies: families.rows,
    productVariants: variants.rows,
    customers: customers.rows,
    suppliers: suppliers.rows,
    priceLists: priceLists.rows,
  };
}

export async function createInventoryItem(input: {
  code: string; name: string; itemType: string; baseUnitId: string; standardCostPaise?: number | null; description?: string | null;
}) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const unit = await client.query('SELECT dimension,is_active FROM units WHERE id=$1', [input.baseUnitId]);
    if (!unit.rows[0] || !unit.rows[0].is_active) throw httpError('Select an active base unit.');
    const result = await client.query(`INSERT INTO inventory_items(code,name,item_type,base_unit_id,standard_cost_paise,description)
      VALUES($1,$2,$3,$4,$5,$6) RETURNING id,code,name,item_type AS "itemType",base_unit_id AS "baseUnitId"`,
    [input.code.toUpperCase(), input.name, input.itemType, input.baseUnitId, input.standardCostPaise ?? null, input.description ?? '']);
    await client.query('COMMIT');
    return result.rows[0];
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}

export async function updateInventoryItem(id: string, input: { name?: string; standardCostPaise?: number | null; description?: string | null; isActive?: boolean }) {
  const current = await pool.query('SELECT id FROM inventory_items WHERE id=$1', [id]);
  if (!current.rowCount) throw httpError('Inventory item not found.', 404);
  const result = await pool.query(`UPDATE inventory_items SET
      name=COALESCE($2,name), standard_cost_paise=CASE WHEN $3::boolean THEN $4::bigint ELSE standard_cost_paise END,
      description=COALESCE($5,description), is_active=COALESCE($6,is_active), updated_at=now()
    WHERE id=$1 RETURNING id,code,name,item_type AS "itemType",standard_cost_paise AS "standardCostPaise",is_active AS "isActive"`,
  [id, input.name ?? null, Object.prototype.hasOwnProperty.call(input, 'standardCostPaise'), input.standardCostPaise ?? null, input.description ?? null, input.isActive ?? null]);
  return result.rows[0];
}

export async function createProductFamily(input: { code: string; name: string; category?: string; description?: string | null }) {
  const result = await pool.query(`INSERT INTO product_families(code,name,category,description) VALUES($1,$2,$3,$4)
    RETURNING id,code,name,category,description,is_active AS "isActive"`, [input.code.toUpperCase(), input.name, input.category ?? 'Food', input.description ?? '']);
  return result.rows[0];
}

export async function updateProductFamily(id: string, input: { name?: string; category?: string; description?: string; isActive?: boolean }) {
  const result = await pool.query(`UPDATE product_families SET name=COALESCE($2,name),category=COALESCE($3,category),
    description=COALESCE($4,description),is_active=COALESCE($5,is_active),updated_at=now() WHERE id=$1
    RETURNING id,code,name,category,description,is_active AS "isActive"`,
  [id,input.name??null,input.category??null,input.description??null,input.isActive??null]);
  if (!result.rowCount) throw httpError('Product family not found.',404);
  return result.rows[0];
}

export async function assignCustomerPriceList(input: { customerId: string; priceListId: string; validFrom: string; validTo?: string | null }) {
  const client=await pool.connect();
  try {
    await client.query('BEGIN');
    const customer=await client.query('SELECT id FROM customers WHERE id=$1 AND is_active=true FOR SHARE',[input.customerId]);
    const list=await client.query('SELECT id FROM price_lists WHERE id=$1 AND is_active=true FOR SHARE',[input.priceListId]);
    if(!customer.rowCount) throw httpError('Customer is inactive or does not exist.',404);
    if(!list.rowCount) throw httpError('Price list is inactive or does not exist.',404);
    if(input.validTo && input.validTo<input.validFrom) throw httpError('Price-list assignment end date cannot be before its start date.');
    await client.query(`INSERT INTO customer_price_lists(customer_id,price_list_id,valid_from,valid_to) VALUES($1,$2,$3,$4)`,
      [input.customerId,input.priceListId,input.validFrom,input.validTo??null]);
    await client.query('COMMIT');
    return {customerId:input.customerId,priceListId:input.priceListId,validFrom:input.validFrom,validTo:input.validTo??null};
  } catch(error){await client.query('ROLLBACK');throw error;} finally{client.release();}
}

export async function createProductVariant(input: {
  familyId: string; inventoryItemId: string; code: string; name: string; packWeightG: number;
  sellingPricePaise: number; hsnCode?: string | null; gstRateBps?: number;
}) {
  const family = await pool.query('SELECT id FROM product_families WHERE id=$1 AND is_active=true', [input.familyId]);
  if (!family.rowCount) throw httpError('Select an active product family.');
  const item = await pool.query("SELECT item_type FROM inventory_items WHERE id=$1 AND is_active=true", [input.inventoryItemId]);
  if (item.rows[0]?.item_type !== 'finished_good') throw httpError('A product variant must reference an active finished-goods inventory item.');
  const result = await pool.query(`INSERT INTO product_variants(family_id,inventory_item_id,code,name,pack_weight_g,selling_price_paise,hsn_code,gst_rate_bps)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8)
    RETURNING id,code,name,family_id AS "familyId",inventory_item_id AS "inventoryItemId",pack_weight_g AS "packWeightG",
      selling_price_paise AS "sellingPricePaise",hsn_code AS "hsnCode",gst_rate_bps AS "gstRateBps"`,
  [input.familyId, input.inventoryItemId, input.code.toUpperCase(), input.name, input.packWeightG, input.sellingPricePaise, input.hsnCode ?? null, input.gstRateBps ?? 500]);
  return result.rows[0];
}

export async function updateProductVariant(id: string, input: { name?: string; sellingPricePaise?: number; hsnCode?: string | null; gstRateBps?: number; isActive?: boolean }) {
  const result = await pool.query(`UPDATE product_variants SET name=COALESCE($2,name),selling_price_paise=COALESCE($3,selling_price_paise),
    hsn_code=CASE WHEN $4::boolean THEN $5::varchar ELSE hsn_code END,gst_rate_bps=COALESCE($6,gst_rate_bps),
    is_active=COALESCE($7,is_active),updated_at=now() WHERE id=$1
    RETURNING id,code,name,selling_price_paise AS "sellingPricePaise",hsn_code AS "hsnCode",gst_rate_bps AS "gstRateBps",is_active AS "isActive"`,
  [id, input.name ?? null, input.sellingPricePaise ?? null, Object.prototype.hasOwnProperty.call(input, 'hsnCode'), input.hsnCode ?? null, input.gstRateBps ?? null, input.isActive ?? null]);
  if (!result.rowCount) throw httpError('Product variant not found.', 404);
  return result.rows[0];
}

export async function createCustomer(input: {
  code: string; name: string; customerType: string; state: string; stateCode?: string | null; gstin?: string | null;
  email?: string | null; phone?: string | null; billingAddress?: string; creditLimitPaise?: number;
}) {
  const result = await pool.query(`INSERT INTO customers(code,name,customer_type,state,state_code,gstin,email,phone,billing_address,credit_limit_paise)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
    RETURNING id,code,name,customer_type AS "customerType",state,state_code AS "stateCode",gstin,is_active AS "isActive"`,
  [input.code.toUpperCase(), input.name, input.customerType, input.state, input.stateCode ?? null, input.gstin ?? null, input.email ?? null,
    input.phone ?? null, input.billingAddress ?? '', input.creditLimitPaise ?? 0]);
  return result.rows[0];
}

export async function updateCustomer(id: string, input: { name?: string; state?: string; stateCode?: string | null; gstin?: string | null; email?: string | null; phone?: string | null; billingAddress?: string; creditLimitPaise?: number; isActive?: boolean }) {
  const result = await pool.query(`UPDATE customers SET name=COALESCE($2,name),state=COALESCE($3,state),
    state_code=CASE WHEN $4::boolean THEN $5::varchar ELSE state_code END,gstin=CASE WHEN $6::boolean THEN $7::varchar ELSE gstin END,
    email=CASE WHEN $8::boolean THEN $9::varchar ELSE email END,phone=CASE WHEN $10::boolean THEN $11::varchar ELSE phone END,
    billing_address=COALESCE($12,billing_address),credit_limit_paise=COALESCE($13,credit_limit_paise),
    is_active=COALESCE($14,is_active),updated_at=now() WHERE id=$1
    RETURNING id,code,name,customer_type AS "customerType",state,state_code AS "stateCode",is_active AS "isActive"`,
  [id,input.name??null,input.state??null,Object.hasOwn(input,'stateCode'),input.stateCode??null,Object.hasOwn(input,'gstin'),input.gstin??null,
    Object.hasOwn(input,'email'),input.email??null,Object.hasOwn(input,'phone'),input.phone??null,input.billingAddress??null,input.creditLimitPaise??null,input.isActive??null]);
  if (!result.rowCount) throw httpError('Customer not found.', 404);
  return result.rows[0];
}

export async function createSupplier(input: {
  code: string; name: string; state?: string; stateCode?: string | null; gstin?: string | null; email?: string | null; phone?: string | null; address?: string;
}) {
  const result = await pool.query(`INSERT INTO suppliers(code,name,state,state_code,gstin,email,phone,address)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8)
    RETURNING id,code,name,state,state_code AS "stateCode",gstin,email,phone,address,is_active AS "isActive"`,
  [input.code.toUpperCase(),input.name,input.state??'',input.stateCode??null,input.gstin??null,input.email??null,input.phone??null,input.address??'']);
  return result.rows[0];
}

export async function updateSupplier(id: string, input: { name?: string; state?: string; stateCode?: string | null; gstin?: string | null; email?: string | null; phone?: string | null; address?: string; isActive?: boolean }) {
  const result = await pool.query(`UPDATE suppliers SET name=COALESCE($2,name),state=COALESCE($3,state),
    state_code=CASE WHEN $4::boolean THEN $5::varchar ELSE state_code END,gstin=CASE WHEN $6::boolean THEN $7::varchar ELSE gstin END,
    email=CASE WHEN $8::boolean THEN $9::varchar ELSE email END,phone=CASE WHEN $10::boolean THEN $11::varchar ELSE phone END,
    address=COALESCE($12,address),is_active=COALESCE($13,is_active),updated_at=now() WHERE id=$1
    RETURNING id,code,name,state,state_code AS "stateCode",is_active AS "isActive"`,
  [id,input.name??null,input.state??null,Object.hasOwn(input,'stateCode'),input.stateCode??null,Object.hasOwn(input,'gstin'),input.gstin??null,
    Object.hasOwn(input,'email'),input.email??null,Object.hasOwn(input,'phone'),input.phone??null,input.address??null,input.isActive??null]);
  if (!result.rowCount) throw httpError('Supplier not found.', 404);
  return result.rows[0];
}

export async function createPriceList(input: { code: string; name: string; isDefault?: boolean; validFrom?: string | null; validTo?: string | null }) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    if (input.isDefault) await client.query('UPDATE price_lists SET is_default=false,updated_at=now() WHERE is_default=true');
    const result = await client.query(`INSERT INTO price_lists(code,name,is_default,valid_from,valid_to)
      VALUES($1,$2,$3,$4,$5) RETURNING id,code,name,is_default AS "isDefault",is_active AS "isActive"`,
    [input.code.toUpperCase(),input.name,input.isDefault??false,input.validFrom??null,input.validTo??null]);
    await client.query('COMMIT'); return result.rows[0];
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}

export async function setPriceListItem(input: { priceListId: string; productVariantId: string; unitPricePaise: number }) {
  const result = await pool.query(`INSERT INTO price_list_items(price_list_id,product_variant_id,unit_price_paise)
    VALUES($1,$2,$3) ON CONFLICT(price_list_id,product_variant_id) DO UPDATE SET unit_price_paise=EXCLUDED.unit_price_paise,updated_at=now()
    RETURNING id,price_list_id AS "priceListId",product_variant_id AS "productVariantId",unit_price_paise AS "unitPricePaise"`,
  [input.priceListId,input.productVariantId,input.unitPricePaise]);
  return result.rows[0];
}
