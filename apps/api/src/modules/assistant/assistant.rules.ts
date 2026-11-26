import { z } from 'zod';

export const assistantOutputSchema = z.object({
  summary: z.string().min(1).max(1600),
  findings: z.array(z.object({ statement: z.string().min(1).max(800), sourceRefs: z.array(z.string()).max(12) }).strict()).max(12),
  followUpQuestions: z.array(z.string().min(1).max(240)).max(8),
  limitations: z.string().max(800),
}).strict();

export type AssistantOutput = z.infer<typeof assistantOutputSchema>;
export type AssistantSourceRef = { refId: string; type: string; label: string };
export type AssistantEvidence = { scope: string[]; sourceRefs: AssistantSourceRef[]; facts: Record<string, unknown> };

function canonicalNumber(value: string) {
  const numeric = Number(value.replaceAll(',', '').replace(/%$/, ''));
  return Number.isFinite(numeric) ? numeric.toString() : value;
}

function collectEvidenceNumbers(value: unknown, target: Set<string>, key = '') {
  // IDs, codes, and human-facing document numbers are identifiers, not business quantities.
  const normalizedKey = key.toLowerCase();
  if (normalizedKey.includes('id') || normalizedKey.includes('code') || normalizedKey.includes('number')) return;
  if (typeof value === 'number' && Number.isFinite(value)) target.add(canonicalNumber(String(value)));
  else if (typeof value === 'string' && /^-?\d[\d,]*(?:\.\d+)?%?$/.test(value.trim())) target.add(canonicalNumber(value.trim()));
  else if (Array.isArray(value)) value.forEach((item) => collectEvidenceNumbers(item, target, key));
  else if (value && typeof value === 'object') {
    Object.entries(value as Record<string, unknown>).forEach(([childKey, child]) => collectEvidenceNumbers(child, target, childKey));
  }
}

/**
 * Validate the model response against both its output schema and the exact evidence
 * packet returned by ForgeIQ's allow-listed backend queries. This is a second layer
 * after the provider's Structured Outputs constraint; it is intentionally stricter.
 */
export function validateGroundedAssistantOutput(raw: unknown, evidence: AssistantEvidence): AssistantOutput {
  const parsed = assistantOutputSchema.parse(raw);
  const allowedRefs = new Set(evidence.sourceRefs.map((ref) => ref.refId));
  if (parsed.findings.some((finding) => finding.sourceRefs.length === 0 || finding.sourceRefs.some((refId) => !allowedRefs.has(refId)))) {
    throw new Error('The AI response cited missing or unauthorized source records.');
  }

  const evidenceNumbers = new Set<string>();
  collectEvidenceNumbers(evidence.facts, evidenceNumbers);
  const prose = [parsed.summary, ...parsed.findings.map((finding) => finding.statement), ...parsed.followUpQuestions, parsed.limitations].join(' ');
  // Include the sign so an evidenced -6% is not mistaken for an unsupported +6%.
  const numericClaims = prose.match(/(?<![A-Za-z])-?\d[\d,]*(?:\.\d+)?%?/g) ?? [];
  if (numericClaims.some((claim) => !evidenceNumbers.has(canonicalNumber(claim)))) {
    throw new Error('The AI response introduced a numeric claim not present in the authorized evidence.');
  }
  return parsed;
}
