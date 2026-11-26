import { describe, expect, it } from 'vitest';
import { validateGroundedAssistantOutput, type AssistantEvidence } from './assistant.rules.js';

const evidence: AssistantEvidence = {
  scope: ['production:read'],
  sourceRefs: [{ refId: 'production_run:11111111-1111-4111-8111-111111111111', type: 'production_run', label: 'RUN-0001' }],
  facts: { productionRuns: [{ expectedOutput: '200', goodOutput: '188', yieldVariancePct: '-6.00' }] },
};

const validOutput = {
  summary: 'The run produced 188 good units against 200 expected units.',
  findings: [{ statement: 'The yield variance is -6%.', sourceRefs: ['production_run:11111111-1111-4111-8111-111111111111'] }],
  followUpQuestions: ['Is a supervisor explanation recorded?'],
  limitations: 'The records do not establish the cause.',
};

describe('grounded assistant output validation', () => {
  it('accepts evidence-backed numbers and an exact authorized source reference', () => {
    expect(validateGroundedAssistantOutput(validOutput, evidence)).toEqual(validOutput);
  });

  it('rejects a source reference not present in the authorized evidence packet', () => {
    const output = structuredClone(validOutput);
    output.findings[0].sourceRefs = ['invoice:22222222-2222-4222-8222-222222222222'];
    expect(() => validateGroundedAssistantOutput(output, evidence)).toThrow(/unauthorized source records/);
  });

  it('rejects an invented numeric claim', () => {
    const output = structuredClone(validOutput);
    output.findings[0].statement = 'The yield variance is -6%, and waste is 10%.';
    expect(() => validateGroundedAssistantOutput(output, evidence)).toThrow(/numeric claim/);
  });

  it('distinguishes negative variance from positive variance', () => {
    const output = structuredClone(validOutput);
    output.findings[0].statement = 'The yield variance is +6%.';
    expect(() => validateGroundedAssistantOutput(output, evidence)).toThrow(/numeric claim/);
  });

  it('rejects a finding without a source reference', () => {
    const output = structuredClone(validOutput);
    output.findings[0].sourceRefs = [];
    expect(() => validateGroundedAssistantOutput(output, evidence)).toThrow(/unauthorized source records/);
  });
});
