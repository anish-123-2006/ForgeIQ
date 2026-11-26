import { pool } from '../../db/index.js';
const httpError = (message: string, status = 400) => Object.assign(new Error(message), { status });

export async function listProductionExceptions(filters: { status?: string; type?: string } = {}) {
  const result = await pool.query(`SELECT e.id,e.production_run_id AS "runId",r.run_number AS "runNumber",pv.name AS "productName",
    e.exception_type AS type,e.expected_value::text AS expected,e.actual_value::text AS actual,e.variance_pct::text AS "variancePct",
    e.severity,e.status,e.reason,e.reason_code AS "reasonCode",e.follow_up_action AS "followUpAction",
    e.created_at AS "createdAt",e.reviewed_at AS "reviewedAt",reviewer.full_name AS "reviewedBy",
    COALESCE((SELECT json_agg(json_build_object('id',ev.id,'fromStatus',ev.from_status,'toStatus',ev.to_status,'reasonCode',ev.reason_code,
      'comment',ev.comment,'actorName',actor.full_name,'createdAt',ev.created_at) ORDER BY ev.created_at)
      FROM production_exception_events ev LEFT JOIN users actor ON actor.id=ev.actor_user_id WHERE ev.exception_id=e.id),'[]'::json) AS history
    FROM production_exceptions e JOIN production_runs r ON r.id=e.production_run_id
    JOIN product_variants pv ON pv.id=r.product_variant_id LEFT JOIN users reviewer ON reviewer.id=e.reviewed_by
    WHERE ($1::text IS NULL OR e.status=$1) AND ($2::text IS NULL OR e.exception_type ILIKE '%'||$2||'%')
    ORDER BY CASE e.severity WHEN 'critical' THEN 0 WHEN 'warning' THEN 1 ELSE 2 END,e.created_at DESC LIMIT 500`,
  [filters.status ?? null, filters.type ?? null]);
  return result.rows;
}

export async function getProductionIntelligenceSummary() {
  const [status, types, recent] = await Promise.all([
    pool.query(`SELECT status,COUNT(*)::int AS count FROM production_exceptions GROUP BY status`),
    pool.query(`SELECT exception_type AS type,COUNT(*)::int AS count,ROUND(AVG(ABS(variance_pct)),2)::text AS "avgAbsoluteVariancePct"
      FROM production_exceptions GROUP BY exception_type ORDER BY count DESC`),
    pool.query(`SELECT r.id,r.run_number AS "runNumber",pv.name AS "productName",r.expected_output::text AS "expectedOutput",
      r.good_output::text AS "goodOutput",CASE WHEN r.expected_output=0 THEN 0 ELSE
      ROUND(((r.good_output-r.expected_output)/r.expected_output*100)::numeric,2) END::text AS "yieldVariancePct",
      r.posted_at AS "postedAt",COUNT(e.id)::int AS "exceptionCount"
      FROM production_runs r JOIN product_variants pv ON pv.id=r.product_variant_id
      LEFT JOIN production_exceptions e ON e.production_run_id=r.id
      WHERE r.status='posted' GROUP BY r.id,pv.name ORDER BY r.posted_at DESC LIMIT 20`),
  ]);
  return { byStatus: status.rows, byType: types.rows, recentRuns: recent.rows };
}

export async function transitionProductionException(actorUserId: string, exceptionId: string, input: {
  action: 'start_review' | 'explain' | 'acknowledge' | 'close'; reason?: string; reasonCode?: string; followUpAction?: string;
}) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const exception = await client.query(`SELECT id,production_run_id,status,reason,reason_code FROM production_exceptions WHERE id=$1 FOR UPDATE`, [exceptionId]);
    if (!exception.rows[0]) throw httpError('Production exception not found.', 404);
    const fromStatus = String(exception.rows[0].status);
    let toStatus = fromStatus;
    if (input.action === 'start_review' && fromStatus === 'open') toStatus = 'under_review';
    else if (input.action === 'explain' && ['open','under_review'].includes(fromStatus)) {
      if (!input.reason || input.reason.trim().length < 3) throw httpError('Provide an investigation explanation of at least 3 characters.');
      toStatus = 'explained';
    } else if (input.action === 'acknowledge' && fromStatus === 'explained') toStatus = 'acknowledged';
    else if (input.action === 'close' && fromStatus === 'acknowledged') toStatus = 'closed';
    else throw httpError(`Cannot perform ${input.action} while the exception is ${fromStatus}.`, 409);

    const reason = input.action === 'explain' ? input.reason!.trim() : exception.rows[0].reason;
    const reasonCode = input.reasonCode?.trim() || exception.rows[0].reason_code || null;
    const followUp = input.followUpAction?.trim() || null;
    await client.query(`UPDATE production_exceptions SET status=$2,
      reason=CASE WHEN $3::text IS NULL THEN reason ELSE $3 END,
      reason_code=COALESCE($4,reason_code),follow_up_action=COALESCE($5,follow_up_action),
      reviewed_by=CASE WHEN $2 IN ('acknowledged','closed') THEN $6 ELSE reviewed_by END,
      reviewed_at=CASE WHEN $2 IN ('acknowledged','closed') THEN now() ELSE reviewed_at END
      WHERE id=$1`, [exceptionId, toStatus, input.action === 'explain' ? reason : null, reasonCode, followUp, actorUserId]);
    await client.query(`INSERT INTO production_exception_events(exception_id,from_status,to_status,reason_code,comment,actor_user_id)
      VALUES($1,$2,$3,$4,$5,$6)`, [exceptionId, fromStatus, toStatus, reasonCode, input.reason?.trim() || followUp || input.action, actorUserId]);
    await client.query(`INSERT INTO audit_events(actor_user_id,action,target_type,target_id,metadata)
      VALUES($1,$2,'production_exception',$3,$4::jsonb)`,
    [actorUserId, `production.exception_${input.action}`, exceptionId, JSON.stringify({ fromStatus, toStatus, reasonCode, reason: input.reason ?? null, followUpAction: followUp })]);
    await client.query('COMMIT');
    return { id: exceptionId, runId: exception.rows[0].production_run_id, fromStatus, status: toStatus, reason, reasonCode, followUpAction: followUp };
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}
