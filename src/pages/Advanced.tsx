import { useEffect, useState, type FormEvent } from 'react';
import { Badge, Button, Card, Input, Stat, Table } from '../components/ui';
import { apiRequest } from '../lib/api';
import { useAuth } from '../lib/auth';

const errorText = (error: unknown) => error instanceof Error ? error.message : 'An unexpected error occurred.';
const today = () => { const now = new Date(); return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };

type PlanLine = {
  productVariantId: string; productCode: string; productName: string; packWeightG: number;
  approvedDemand: number | string; submittedDemand: number | string; includedDemand: number | string;
  reservedForDemand: number | string; onHand: number | string; totalReserved: number | string;
  available: number | string; uncoveredDemand: number | string; net: number | string;
  batches: number | string; outputPerBatch: number | string | null; surplus: number | string;
  status: string; materials: Array<Record<string, any>>;
};
type Plan = { id: string; planNumber: string; requiredBy?: string | null; includeSubmittedDemand: boolean; status: string;
  summary: Record<string, any>; createdAt: string; lines?: PlanLine[]; totalProductLines?: number; linesWithShortage?: number };

export function PlanningWorkspace() {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [selected, setSelected] = useState<Plan | null>(null);
  const [requiredBy, setRequiredBy] = useState('');
  const [includeSubmitted, setIncludeSubmitted] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const load = async () => {
    setLoading(true); setError('');
    try {
      const result = await apiRequest<{ plans: Plan[] }>('/planning/runs');
      setPlans(result.plans);
    } catch (e) { setError(errorText(e)); }
    finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, []);

  const generate = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setError(''); setSuccess('');
    try {
      const result = await apiRequest<{ plan: Plan }>('/planning/runs', {
        method: 'POST',
        body: JSON.stringify({ requiredBy: requiredBy || undefined, includeSubmittedDemand: includeSubmitted }),
      });
      setSelected(result.plan);
      setSuccess(`${result.plan.planNumber} created as a recommendation. No stock was reserved or consumed.`);
      await load();
    } catch (e) { setError(errorText(e)); }
    finally { setBusy(false); }
  };
  const inspect = async (id: string) => {
    setError('');
    try { const result = await apiRequest<{ plan: Plan }>(`/planning/runs/${id}`); setSelected(result.plan); }
    catch (e) { setError(errorText(e)); }
  };
  const lines = selected?.lines ?? [];
  const lineValue = (line: any, key: string) => line[key] ?? line[key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`)];

  return <div className="space-y-4">
    {error && <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</div>}
    {success && <div role="status" className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{success}</div>}
    <Card title="Production planning — recommendation only">
      <p className="mb-3 text-sm text-steel">ForgeIQ considers approved order demand by product variant, quantities already reserved for those orders, and unreserved finished-goods stock. Submitted orders are excluded by default and can be included as clearly labelled tentative demand.</p>
      <form onSubmit={generate} className="grid gap-3 md:grid-cols-[1fr_1fr_auto] md:items-end">
        <Input label="Required by (optional)" type="date" min={today()} value={requiredBy} onChange={(e) => setRequiredBy(e.target.value)} />
        <label className="flex items-center gap-2 rounded-md border border-ink/15 px-3 py-2 text-sm"><input type="checkbox" checked={includeSubmitted} onChange={(e) => setIncludeSubmitted(e.target.checked)}/><span>Include submitted orders as tentative demand</span></label>
        <Button v="primary" type="submit" disabled={busy}>{busy ? 'Calculating…' : 'Generate recommendation'}</Button>
      </form>
      <p className="mt-3 text-xs text-steel">This operation saves an immutable planning snapshot only. It does not create a production run, reserve finished stock, issue raw materials or change any ledger.</p>
    </Card>
    {selected && <>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat l="Plan" v={selected.planNumber}/>
        <Stat l="Products reviewed" v={selected.summary?.productLines ?? selected.totalProductLines ?? lines.length}/>
        <Stat l="Products needing production" v={selected.summary?.linesWithShortage ?? selected.linesWithShortage ?? 0}/>
        <Stat l="Recommended batches" v={selected.summary?.recommendedBatches ?? lines.reduce((sum: number, line: any) => sum + Number(line.batches ?? 0), 0)}/>
      </div>
      <Card title={`Recommendation details — ${selected.planNumber}`} right={<Button v="ghost" onClick={() => setSelected(null)}>Close</Button>}>
        <Table head={['Product variant','Approved demand','Tentative demand','Reserved for demand','Available stock','Net production','Batches','Surplus','Status']} rows={lines.map((line: any) => {
          const get = (key: string) => lineValue(line, key);
          return [<span><b>{get('productName')}</b><span className="ml-2 text-xs text-steel">{get('productCode')}</span></span>,
            Number(get('approvedDemand') ?? 0), Number(get('submittedDemand') ?? 0), Number(get('reservedForDemand') ?? 0), Number(get('available') ?? 0),
            <b>{Number(get('net') ?? get('netProductionQuantity') ?? 0)}</b>, Number(get('batches') ?? get('recommendedBatches') ?? 0),
            Number(get('surplus') ?? get('expectedSurplus') ?? 0),
            <Badge t={get('status') === 'ready' ? 'ok' : 'warn'}>{String(get('status') ?? get('lineStatus'))}</Badge>];
        })}/>
      </Card>
      {lines.filter((line: any) => Number(line.net ?? line.netProductionQuantity ?? 0) > 0).map((line: any) => {
        const name = line.productName ?? 'Product variant';
        const materials = line.materials ?? line.materialRequirements ?? line.material_requirements ?? [];
        return <Card key={line.productVariantId} title={`Material requirements — ${name}`}>
          <Table head={['Material','Required','Available','Shortage','Status']} rows={materials.map((material: any) => {
            const required = material.requiredBaseQuantity;
            const shortage = material.shortage;
            return [material.itemName, required === null ? `${material.requiredQuantity} ${material.requiredUnitCode} (conversion error)` : `${required} ${material.baseUnitCode}`,
              `${material.available} ${material.baseUnitCode}`, shortage === null ? '—' : `${shortage} ${material.baseUnitCode}`,
              material.conversionError ? <Badge t="bad">Unit error</Badge> : Number(shortage) > 0 ? <Badge t="warn">Short</Badge> : <Badge t="ok">Enough</Badge>];
          })}/>
        </Card>;
      })}
    </>}
    <Card title="Saved planning recommendations" right={<Button v="ghost" onClick={() => void load()}>Refresh</Button>}>
      {loading ? <p className="text-sm text-steel">Loading planning history…</p> : <Table head={['Plan','Required by','Demand policy','Products','Shortages','Created','Action']} rows={plans.map((plan) => [<b>{plan.planNumber}</b>,plan.requiredBy ?? 'Not specified',plan.includeSubmittedDemand ? 'Approved + tentative' : 'Approved only',plan.totalProductLines,plan.linesWithShortage,new Date(plan.createdAt).toLocaleString(),<Button v="ghost" onClick={() => void inspect(plan.id)}>Inspect</Button>])}/>}
    </Card>
  </div>;
}

 type AssistantAnswer = {
  id: string; createdAt: string; provider: string; model: string; status: string;
  output: { summary: string; findings: Array<{ statement: string; sourceRefs: string[] }>; followUpQuestions: string[]; limitations: string };
  sourceRefs: Array<{ refId: string; type: string; label: string }>;
};

export function AssistantWorkspace() {
  const { can } = useAuth();
  const [question, setQuestion] = useState('Why did the latest production run have a yield variance?');
  const [runId, setRunId] = useState('');
  const [answer, setAnswer] = useState<AssistantAnswer | null>(null);
  const [history, setHistory] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [feedbackMessage, setFeedbackMessage] = useState('');

  const loadHistory = async () => {
    try { const result = await apiRequest<{ requests: any[] }>('/assistant/history'); setHistory(result.requests); }
    catch { /* History is supplementary; ask remains available. */ }
  };
  useEffect(() => { void loadHistory(); }, []);

  const ask = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setError(''); setFeedbackMessage(''); setAnswer(null);
    try {
      const result = await apiRequest<{ answer: AssistantAnswer }>('/assistant/ask', {
        method: 'POST', body: JSON.stringify({ question, runId: runId.trim() || undefined }),
      });
      setAnswer(result.answer); await loadHistory();
    } catch (e) { setError(errorText(e)); }
    finally { setBusy(false); }
  };
  const sendFeedback = async (rating: 'helpful' | 'not_helpful') => {
    if (!answer) return;
    try {
      await apiRequest(`/assistant/${answer.id}/feedback`, { method: 'POST', body: JSON.stringify({ rating }) });
      setFeedbackMessage('Feedback saved. Thank you.');
    } catch (e) { setError(errorText(e)); }
  };

  return <div className="space-y-4">
    {error && <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</div>}
    <Card title="ForgeIQ intelligence assistant">
      <div className="mb-3 flex flex-wrap gap-2"><Badge t="info">Read-only advisory</Badge><Badge t={answer?.status === 'completed' ? 'ok' : 'warn'}>{answer?.status === 'completed' ? 'LLM response' : 'Evidence-first mode'}</Badge></div>
      <p className="mb-3 text-sm text-steel">The backend retrieves only the business records your account is allowed to read. The assistant receives this structured evidence, cites allowed source records and may suggest investigation questions. It cannot execute SQL, change stock, post invoices, allocate payments or approve orders.</p>
      <form onSubmit={ask} className="space-y-3">
        <label className="block text-sm font-medium">Ask about ForgeIQ data<textarea className="mt-1 min-h-24 w-full rounded-md border border-ink/20 bg-white p-3 text-sm" value={question} onChange={(e) => setQuestion(e.target.value)} minLength={3} maxLength={2000} required/></label>
        {can('production:read') && <Input label="Optional production run ID (UUID)" value={runId} onChange={(e) => setRunId(e.target.value)} placeholder="Leave empty to use recent posted runs"/>}
        <div className="flex flex-wrap gap-2"><Button v="primary" type="submit" disabled={busy || question.trim().length < 3}>{busy ? 'Reviewing authorized evidence…' : 'Ask ForgeIQ'}</Button>
          <Button v="ghost" type="button" onClick={() => setQuestion('Which raw materials are below their configured reorder levels?')}>Check low stock</Button>
          <Button v="ghost" type="button" onClick={() => setQuestion('Which production exceptions still require investigation?')}>Review exceptions</Button>
          {can('billing:read') && <Button v="ghost" type="button" onClick={() => setQuestion('Summarize outstanding receivables from the available invoices.')}>Receivables summary</Button>}
        </div>
      </form>
    </Card>
    {answer && <>
      <Card title="Assistant response" right={<Badge t={answer.status === 'completed' ? 'ok' : 'warn'}>{answer.provider} · {answer.model}</Badge>}>
        <p className="font-semibold text-ink">{answer.output.summary}</p>
        <div className="mt-3 space-y-3">{answer.output.findings.map((finding, index) => <div key={index} className="rounded-md border border-ink/10 p-3"><p className="text-sm">{finding.statement}</p>
          <div className="mt-2 flex flex-wrap gap-1">{finding.sourceRefs.map((refId) => { const source = answer.sourceRefs.find((item) => item.refId === refId); return <Badge key={refId} t="info">{source?.label ?? refId}</Badge>; })}</div>
        </div>)}</div>
        {answer.output.followUpQuestions.length > 0 && <div className="mt-4"><h3 className="mb-2 text-sm font-semibold">Suggested investigation questions</h3><ul className="list-disc space-y-1 pl-5 text-sm text-steel">{answer.output.followUpQuestions.map((item, index) => <li key={index}>{item}</li>)}</ul></div>}
        {answer.output.limitations && <p className="mt-4 rounded-md bg-paper p-3 text-xs text-steel">Limitations: {answer.output.limitations}</p>}
        {can('assistant:feedback') && <div className="mt-3 flex flex-wrap items-center gap-2"><span className="text-xs text-steel">Was this useful?</span><Button v="ghost" onClick={() => void sendFeedback('helpful')}>Helpful</Button><Button v="ghost" onClick={() => void sendFeedback('not_helpful')}>Not helpful</Button>{feedbackMessage&&<span role="status" className="text-xs text-emerald-700">{feedbackMessage}</span>}</div>}
      </Card>
      <Card title="Sources retrieved by the backend"><Table head={['Type','Record']} rows={answer.sourceRefs.map((source) => [source.type,source.label])}/></Card>
    </>}
    <Card title="Your recent assistant requests" right={<Button v="ghost" onClick={() => void loadHistory()}>Refresh</Button>}>
      <Table head={['Question','Provider','Status','Requested']} rows={history.map((item) => [item.question,item.provider,<Badge t={item.status === 'completed' ? 'ok' : 'warn'}>{item.status}</Badge>,new Date(item.createdAt).toLocaleString()])}/>
    </Card>
  </div>;
}
