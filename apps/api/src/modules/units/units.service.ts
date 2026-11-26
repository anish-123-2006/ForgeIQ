import { pool } from '../../db/index.js';

export interface UnitRow {
  id: string;
  code: string;
  label: string;
  dimension: string;
  precision: number;
  isBase: boolean;
  isActive: boolean;
}

export async function listUnits() {
  const [units, conversions] = await Promise.all([
    pool.query(`SELECT id, code, label, dimension, precision, is_base AS "isBase", is_active AS "isActive"
      FROM units ORDER BY dimension, code`),
    pool.query(`SELECT c.id, fu.code AS "fromCode", tu.code AS "toCode", c.factor::text AS factor
      FROM unit_conversions c JOIN units fu ON fu.id=c.from_unit_id JOIN units tu ON tu.id=c.to_unit_id
      ORDER BY fu.code, tu.code`),
  ]);
  return { units: units.rows as UnitRow[], conversions: conversions.rows };
}

export async function getUnit(client: { query: (text: string, values?: any[]) => Promise<{ rows: any[] }> }, id: string) {
  const result = await client.query('SELECT id, code, dimension, is_active FROM units WHERE id=$1', [id]);
  return result.rows[0] as { id: string; code: string; dimension: string; is_active: boolean } | undefined;
}

/** Convert quantities only within the same physical dimension. No density guesses. */
export async function convertQuantity(
  client: { query: (text: string, values?: any[]) => Promise<{ rows: any[] }> },
  quantity: number,
  fromUnitId: string,
  toUnitId: string,
): Promise<number> {
  if (!Number.isFinite(quantity) || quantity <= 0) throw Object.assign(new Error('Quantity must be greater than zero.'), { status: 400 });
  const from = await getUnit(client, fromUnitId);
  const to = await getUnit(client, toUnitId);
  if (!from || !to || !from.is_active || !to.is_active) throw Object.assign(new Error('Select active, valid units.'), { status: 400 });
  if (from.dimension !== to.dimension) {
    throw Object.assign(new Error(`Cannot convert ${from.code} to ${to.code}: units belong to different dimensions (${from.dimension} vs ${to.dimension}).`), { status: 400 });
  }
  if (fromUnitId === toUnitId) return quantity;

  // Build a bidirectional conversion graph for this one physical dimension.
  // Reverse edges use the reciprocal factor; BFS supports multi-step chains
  // such as carton -> packet -> piece without guessing between dimensions.
  const links = await client.query(`SELECT c.from_unit_id,c.to_unit_id,c.factor::text AS factor
    FROM unit_conversions c JOIN units fu ON fu.id=c.from_unit_id JOIN units tu ON tu.id=c.to_unit_id
    WHERE fu.dimension=$1 AND tu.dimension=$1 AND fu.is_active=true AND tu.is_active=true`, [from.dimension]);
  const graph = new Map<string, Array<{ to: string; factor: number }>>();
  const add = (a: string, b: string, factor: number) => graph.set(a, [...(graph.get(a) ?? []), { to: b, factor }]);
  for (const link of links.rows) {
    const factor = Number(link.factor);
    add(link.from_unit_id, link.to_unit_id, factor);
    add(link.to_unit_id, link.from_unit_id, 1 / factor);
  }
  const queue: Array<{ id: string; factor: number }> = [{ id: fromUnitId, factor: 1 }];
  const visited = new Set<string>([fromUnitId]);
  while (queue.length) {
    const current = queue.shift()!;
    for (const edge of graph.get(current.id) ?? []) {
      if (visited.has(edge.to)) continue;
      const factor = current.factor * edge.factor;
      if (edge.to === toUnitId) return quantity * factor;
      visited.add(edge.to);
      queue.push({ id: edge.to, factor });
    }
  }
  throw Object.assign(new Error(`No conversion is configured from ${from.code} to ${to.code}.`), { status: 400 });
}

export async function createUnit(input: { code: string; label: string; dimension: string; precision: number; isBase: boolean }) {
  const result = await pool.query(`INSERT INTO units(code,label,dimension,precision,is_base)
    VALUES($1,$2,$3,$4,$5) RETURNING id,code,label,dimension,precision,is_base AS "isBase",is_active AS "isActive"`,
  [input.code.toLowerCase(), input.label, input.dimension.toLowerCase(), input.precision, input.isBase]);
  return result.rows[0] as UnitRow;
}

export async function createConversion(input: { fromUnitId: string; toUnitId: string; factor: number }) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const from = await getUnit(client, input.fromUnitId);
    const to = await getUnit(client, input.toUnitId);
    if (!from || !to || !from.is_active || !to.is_active) throw Object.assign(new Error('Both units must exist and be active.'), { status: 400 });
    if (from.dimension !== to.dimension) throw Object.assign(new Error('Conversions between different dimensions are not permitted.'), { status: 400 });
    if (from.id === to.id) throw Object.assign(new Error('A unit cannot be converted to itself.'), { status: 400 });
    const inserted = await client.query(`INSERT INTO unit_conversions(from_unit_id,to_unit_id,factor)
      VALUES($1,$2,$3) ON CONFLICT(from_unit_id,to_unit_id) DO UPDATE SET factor=EXCLUDED.factor,updated_at=now()
      RETURNING id`, [input.fromUnitId, input.toUnitId, input.factor]);
    await client.query('COMMIT');
    return inserted.rows[0];
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
}
