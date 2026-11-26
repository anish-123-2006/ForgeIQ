import { pool } from '../../db/index.js';

export type ReportType = 'sales' | 'gst' | 'purchases' | 'stock' | 'production' | 'costing' | 'collections' | 'receivables';

export async function getReport(type: ReportType, from?: string, to?: string) {
  const args = [from ?? null, to ?? null];
  switch (type) {
    case 'sales': {
      const result = await pool.query(`SELECT o.id,o.order_number AS "orderNumber",o.submitted_at AS "date",o.status,
        c.name AS "customerName",u.full_name AS "salesmanName",COUNT(l.id)::int AS "lineCount",
        COALESCE(SUM(l.quantity),0)::text AS quantity,COALESCE(SUM(l.line_total_paise),0)::bigint AS "taxablePaise",
        COALESCE(json_agg(json_build_object('product',pv.name,'quantity',l.quantity::text,'unitPricePaise',l.unit_price_paise,'lineTotalPaise',l.line_total_paise)
          ORDER BY l.line_no) FILTER(WHERE l.id IS NOT NULL),'[]'::json) AS lines
        FROM sales_orders o JOIN customers c ON c.id=o.customer_id JOIN users u ON u.id=o.salesman_user_id
        LEFT JOIN sales_order_lines l ON l.order_id=o.id LEFT JOIN product_variants pv ON pv.id=l.product_variant_id
        WHERE ($1::date IS NULL OR o.submitted_at::date >= $1::date) AND ($2::date IS NULL OR o.submitted_at::date <= $2::date)
        GROUP BY o.id,c.name,u.full_name ORDER BY o.submitted_at DESC LIMIT 1000`, args);
      return { type, dateBasis: 'Order submission date', rows: result.rows };
    }
    case 'gst': {
      const result = await pool.query(`SELECT i.id,i.invoice_number AS "invoiceNumber",i.invoice_date AS date,i.financial_year AS "financialYear",
        c.name AS "customerName",c.state,i.status,i.taxable_paise AS "taxablePaise",i.cgst_paise AS "cgstPaise",i.sgst_paise AS "sgstPaise",
        i.igst_paise AS "igstPaise",i.total_paise AS "totalPaise",cn.credit_note_number AS "creditNoteNumber",cn.total_paise AS "creditNotePaise"
        FROM invoices i JOIN customers c ON c.id=i.customer_id LEFT JOIN credit_notes cn ON cn.invoice_id=i.id
        WHERE ($1::date IS NULL OR i.invoice_date >= $1::date) AND ($2::date IS NULL OR i.invoice_date <= $2::date)
        ORDER BY i.invoice_date DESC,i.invoice_number`, args);
      return { type, dateBasis: 'Invoice date; credit notes are shown separately and do not overwrite invoice snapshots.', rows: result.rows };
    }
    case 'purchases': {
      const result = await pool.query(`SELECT p.id,p.purchase_number AS "purchaseNumber",p.purchase_date AS date,p.status,s.name AS "supplierName",
        p.supplier_invoice_number AS "supplierInvoiceNumber",p.subtotal_paise AS "subtotalPaise",
        COALESCE(json_agg(json_build_object('item',i.name,'orderedQuantity',pl.ordered_quantity::text,'unitCode',u.code,
          'unitRatePaise',pl.unit_rate_paise,'lineTotalPaise',pl.line_total_paise,'receivedQuantity',grl.received_quantity::text)
          ORDER BY pl.line_number) FILTER(WHERE pl.id IS NOT NULL),'[]'::json) AS lines
        FROM purchases p JOIN suppliers s ON s.id=p.supplier_id LEFT JOIN purchase_lines pl ON pl.purchase_id=p.id
        LEFT JOIN inventory_items i ON i.id=pl.inventory_item_id LEFT JOIN units u ON u.id=pl.purchase_unit_id
        LEFT JOIN goods_receipt_lines grl ON grl.purchase_line_id=pl.id
        WHERE ($1::date IS NULL OR p.purchase_date >= $1::date) AND ($2::date IS NULL OR p.purchase_date <= $2::date)
        GROUP BY p.id,s.name ORDER BY p.purchase_date DESC,p.created_at DESC`, args);
      return { type, dateBasis: 'Purchase document date; received quantities are shown separately from ordered quantities.', rows: result.rows };
    }
    case 'stock': {
      const result = await pool.query(`SELECT i.id,i.code,i.name,i.item_type AS "itemType",u.code AS "baseUnitCode",
        COALESCE(SUM(sm.quantity_base),0)::text AS "onHand",COALESCE(r.reserved,0)::text AS reserved,
        (COALESCE(SUM(sm.quantity_base),0)-COALESCE(r.reserved,0))::text AS available,
        COALESCE(rl.threshold_quantity,0)::text AS "reorderLevel"
        FROM inventory_items i JOIN units u ON u.id=i.base_unit_id LEFT JOIN stock_movements sm ON sm.inventory_item_id=i.id
        LEFT JOIN (SELECT inventory_item_id,SUM(quantity_base) AS reserved FROM stock_reservations WHERE status='active' GROUP BY inventory_item_id) r ON r.inventory_item_id=i.id
        LEFT JOIN stock_reorder_levels rl ON rl.inventory_item_id=i.id WHERE i.is_active=true
        GROUP BY i.id,u.code,r.reserved,rl.threshold_quantity ORDER BY i.item_type,i.name`);
      const movements = await pool.query(`SELECT sm.id,sm.inventory_item_id AS "itemId",i.name AS "itemName",sm.movement_type AS type,
        sm.quantity_base::text AS quantity,u.code AS unit,sm.source_type AS "sourceType",sm.source_id AS "sourceId",sm.created_at AS date,sm.ledger_sequence AS "ledgerSequence"
        FROM stock_movements sm JOIN inventory_items i ON i.id=sm.inventory_item_id JOIN units u ON u.id=sm.base_unit_id
        WHERE ($1::date IS NULL OR sm.created_at::date >= $1::date) AND ($2::date IS NULL OR sm.created_at::date <= $2::date)
        ORDER BY sm.ledger_sequence DESC LIMIT 2000`, args);
      return { type, dateBasis: 'Stock on hand is current; movement history is filtered by movement date.', rows: result.rows, movements: movements.rows };
    }
    case 'production': {
      const result = await pool.query(`SELECT r.id,r.run_number AS "runNumber",pv.name AS "productName",r.status,r.created_at AS "createdAt",r.posted_at AS "postedAt",
        r.batch_count::text AS "batchCount",r.expected_output::text AS "expectedOutput",r.good_output::text AS "goodOutput",
        CASE WHEN r.expected_output=0 THEN 0 ELSE ROUND(((r.good_output-r.expected_output)/r.expected_output*100)::numeric,2) END::text AS "yieldVariancePct",
        COUNT(DISTINCT e.id)::int AS "exceptionCount",COALESCE(STRING_AGG(DISTINCT e.exception_type,', '),'') AS exceptions
        FROM production_runs r JOIN product_variants pv ON pv.id=r.product_variant_id LEFT JOIN production_exceptions e ON e.production_run_id=r.id
        WHERE ($1::date IS NULL OR COALESCE(r.posted_at,r.created_at)::date >= $1::date) AND ($2::date IS NULL OR COALESCE(r.posted_at,r.created_at)::date <= $2::date)
        GROUP BY r.id,pv.name ORDER BY COALESCE(r.posted_at,r.created_at) DESC LIMIT 1000`, args);
      return { type, dateBasis: 'Posted date, falling back to creation date for draft runs.', rows: result.rows };
    }
    case 'costing': {
      const result = await pool.query(`SELECT c.id,r.run_number AS "runNumber",pv.name AS "productName",c.valuation_method AS "valuationMethod",
        c.output_quantity::text AS "outputQuantity",c.material_cost_paise AS "materialCostPaise",c.packaging_cost_paise AS "packagingCostPaise",
        c.overhead_cost_paise AS "overheadCostPaise",c.total_cost_paise AS "totalCostPaise",c.cost_per_output_paise::text AS "costPerOutputPaise",
        c.selling_price_paise AS "sellingPricePaise",c.created_at AS date
        FROM production_costs c JOIN production_runs r ON r.id=c.production_run_id JOIN product_variants pv ON pv.id=r.product_variant_id
        WHERE ($1::date IS NULL OR c.created_at::date >= $1::date) AND ($2::date IS NULL OR c.created_at::date <= $2::date)
        ORDER BY c.created_at DESC`, args);
      return { type, dateBasis: 'Cost snapshot creation date. Snapshots preserve the method and rates used at calculation time.', rows: result.rows };
    }
    case 'collections': {
      const result = await pool.query(`SELECT p.id,p.payment_number AS "paymentNumber",p.payment_date AS date,c.name AS "customerName",
        p.payment_method AS method,p.reference_number AS reference,p.amount_paise AS "amountPaise",
        COALESCE(SUM(pa.amount_paise),0)::bigint AS "allocatedPaise",(p.amount_paise-COALESCE(SUM(pa.amount_paise),0))::bigint AS "unappliedPaise",
        (pr.id IS NOT NULL) AS reversed,pr.reason AS "reversalReason"
        FROM payments p JOIN customers c ON c.id=p.customer_id LEFT JOIN payment_allocations pa ON pa.payment_id=p.id
        LEFT JOIN payment_reversals pr ON pr.payment_id=p.id
        WHERE ($1::date IS NULL OR p.payment_date >= $1::date) AND ($2::date IS NULL OR p.payment_date <= $2::date)
        GROUP BY p.id,c.name,pr.id,pr.reason ORDER BY p.payment_date DESC,p.created_at DESC`, args);
      return { type, dateBasis: 'Receipt date; reversed receipts remain visible but are excluded from receivable settlement.', rows: result.rows };
    }
    case 'receivables': {
      const result = await pool.query(`WITH applied AS (SELECT pa.invoice_id,SUM(pa.amount_paise)::bigint AS paid
        FROM payment_allocations pa JOIN payments p ON p.id=pa.payment_id LEFT JOIN payment_reversals pr ON pr.payment_id=p.id
        WHERE pr.id IS NULL GROUP BY pa.invoice_id)
        SELECT i.id,i.invoice_number AS "invoiceNumber",i.invoice_date AS date,c.name AS "customerName",i.total_paise AS "totalPaise",
          COALESCE(a.paid,0)::bigint AS "paidPaise",(i.total_paise-COALESCE(a.paid,0))::bigint AS "outstandingPaise",
          GREATEST(0,CURRENT_DATE-i.invoice_date)::int AS "ageDays",
          CASE WHEN CURRENT_DATE-i.invoice_date<=30 THEN '0-30' WHEN CURRENT_DATE-i.invoice_date<=60 THEN '31-60'
          WHEN CURRENT_DATE-i.invoice_date<=90 THEN '61-90' ELSE '90+' END AS "ageingBucket"
        FROM invoices i JOIN customers c ON c.id=i.customer_id LEFT JOIN applied a ON a.invoice_id=i.id
        WHERE i.status='issued' AND i.total_paise-COALESCE(a.paid,0)>0
          AND ($1::date IS NULL OR i.invoice_date >= $1::date) AND ($2::date IS NULL OR i.invoice_date <= $2::date)
        ORDER BY i.invoice_date,c.name`, args);
      return { type, dateBasis: 'Ageing uses invoice date because no agreed customer due-date policy has been configured.', rows: result.rows };
    }
  }
}

export async function getDashboardSummary(from?: string, to?: string, actorUserId?: string, permissions: string[] = []) {
  const ordersPromise = permissions.includes('orders:read:any')
    ? pool.query(`SELECT COUNT(*) FILTER(WHERE status NOT IN ('dispatched','rejected','cancelled'))::int AS "openOrders",
        COUNT(*)::int AS "totalOrders" FROM sales_orders`)
    : permissions.includes('orders:read:own') && actorUserId
      ? pool.query(`SELECT COUNT(*) FILTER(WHERE status NOT IN ('dispatched','rejected','cancelled'))::int AS "openOrders",
          COUNT(*)::int AS "totalOrders" FROM sales_orders WHERE salesman_user_id=$1`, [actorUserId])
      : Promise.resolve({ rows: [null] } as any);

  const [stock, stockItems, sales, exceptions, receivables, collections, orders] = await Promise.all([
    pool.query(`SELECT COUNT(*) FILTER(WHERE on_hand-reserved<=reorder_level)::int AS "lowStockCount",COUNT(*)::int AS "trackedItems"
      FROM (SELECT i.id,COALESCE(SUM(sm.quantity_base),0) AS on_hand,COALESCE(r.reserved,0) AS reserved,COALESCE(rl.threshold_quantity,0) AS reorder_level
        FROM inventory_items i LEFT JOIN stock_movements sm ON sm.inventory_item_id=i.id
        LEFT JOIN (SELECT inventory_item_id,SUM(quantity_base) AS reserved FROM stock_reservations WHERE status='active' GROUP BY inventory_item_id) r ON r.inventory_item_id=i.id
        LEFT JOIN stock_reorder_levels rl ON rl.inventory_item_id=i.id WHERE i.is_active=true GROUP BY i.id,r.reserved,rl.threshold_quantity) x`),
    pool.query(`SELECT i.id,i.code,i.name,i.item_type AS "itemType",u.code AS "baseUnitCode",
        COALESCE(SUM(sm.quantity_base),0)::text AS "onHand",COALESCE(r.reserved,0)::text AS reserved,
        (COALESCE(SUM(sm.quantity_base),0)-COALESCE(r.reserved,0))::text AS available,
        COALESCE(rl.threshold_quantity,0)::text AS "reorderLevel"
      FROM inventory_items i JOIN units u ON u.id=i.base_unit_id LEFT JOIN stock_movements sm ON sm.inventory_item_id=i.id
      LEFT JOIN (SELECT inventory_item_id,SUM(quantity_base) AS reserved FROM stock_reservations WHERE status='active' GROUP BY inventory_item_id) r ON r.inventory_item_id=i.id
      LEFT JOIN stock_reorder_levels rl ON rl.inventory_item_id=i.id WHERE i.is_active=true
      GROUP BY i.id,u.code,r.reserved,rl.threshold_quantity ORDER BY i.item_type,i.name`),
    pool.query(`SELECT COUNT(*)::int AS "invoiceCount",COALESCE(SUM(total_paise),0)::bigint AS "salesPaise" FROM invoices
      WHERE status='issued' AND ($1::date IS NULL OR invoice_date >= $1::date) AND ($2::date IS NULL OR invoice_date <= $2::date)`, [from ?? null, to ?? null]),
    pool.query(`SELECT COUNT(*)::int AS "openExceptions" FROM production_exceptions WHERE status IN ('open','under_review')`),
    pool.query(`WITH a AS (SELECT pa.invoice_id,SUM(pa.amount_paise)::bigint paid FROM payment_allocations pa JOIN payments p ON p.id=pa.payment_id
      LEFT JOIN payment_reversals pr ON pr.payment_id=p.id WHERE pr.id IS NULL GROUP BY pa.invoice_id)
      SELECT COALESCE(SUM(i.total_paise-COALESCE(a.paid,0)),0)::bigint AS "outstandingPaise" FROM invoices i LEFT JOIN a ON a.invoice_id=i.id WHERE i.status='issued' AND i.total_paise>COALESCE(a.paid,0)`),
    pool.query(`SELECT COALESCE(SUM(p.amount_paise),0)::bigint AS "collectionsPaise" FROM payments p LEFT JOIN payment_reversals pr ON pr.payment_id=p.id
      WHERE pr.id IS NULL AND ($1::date IS NULL OR p.payment_date >= $1::date) AND ($2::date IS NULL OR p.payment_date <= $2::date)`, [from ?? null, to ?? null]),
    ordersPromise,
  ]);
  return { stock: stock.rows[0], stockItems: stockItems.rows, sales: sales.rows[0], exceptions: exceptions.rows[0],
    receivables: receivables.rows[0], collections: collections.rows[0], orders: orders.rows[0] };
}
