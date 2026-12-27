import { describe, expect, it, vi } from 'vitest';
import type Anthropic from '@anthropic-ai/sdk';
import { answerHelpQuestion, historyMessages, helpPrompt, HelpAnswerError, HELP_GUIDE, HELP_MODEL } from '../src/index.ts';
import { BATTERY_CABLE_A, THHN_A } from '../../solar-engine/src/bom-builder.ts';
import { egcMm2, PV_CABLE_MM2, stringFuseA } from '../../solar-engine/src/protection-sizes.ts';

function fakeClient(response: Record<string, unknown>) {
  const parse = vi.fn().mockResolvedValue({ stop_reason: 'end_turn', model: HELP_MODEL, usage: { input_tokens: 100, cache_read_input_tokens: 3000, output_tokens: 80 }, ...response });
  return { client: { beta: { messages: { parse } } } as unknown as Anthropic, parse };
}

describe('help answers', () => {
  it('asks with the cached guide, low effort and refusal fallbacks', async () => {
    const { client, parse } = fakeClient({ parsed_output: { answer: ' Open Clients and add the client. ', covered_by_guide: true } });
    const r = await answerHelpQuestion(client, { question: 'How do I add a client?', page: 'Clients', role: 'owner' });
    expect(r.answer).toEqual({ answer: 'Open Clients and add the client.', covered_by_guide: true });
    expect(r.inputTokens).toBe(3100);
    const req = parse.mock.calls[0]![0];
    expect(req.model).toBe('claude-opus-5-5');
    expect(req.fallbacks).toBe('default');
    expect(req.output_config.effort).toBe('low');
    expect(req.system[0].cache_control).toEqual({ type: 'ephemeral' });
    expect(req.system[0].text).toContain(HELP_GUIDE);
    expect(req.messages[0].content).toContain('Sent from: Clients');
  });
  it('refusals and empty answers are errors, so the team answers instead', async () => {
    await expect(answerHelpQuestion(fakeClient({ stop_reason: 'refusal' }).client, { question: 'x', page: null, role: null })).rejects.toBeInstanceOf(HelpAnswerError);
    await expect(answerHelpQuestion(fakeClient({ parsed_output: { answer: ' ', covered_by_guide: false } }).client, { question: 'x', page: null, role: null })).rejects.toBeInstanceOf(HelpAnswerError);
  });
  it('follow-ups send the earlier turns first', async () => {
    const { client, parse } = fakeClient({ parsed_output: { answer: 'Use the proposal link.', covered_by_guide: true } });
    await answerHelpQuestion(client, { question: 'And the link?', page: 'Quote', role: 'sales', history: [{ q: 'How do I send a quote?', a: 'Open the Quote tab.' }, { q: 'unanswered', a: null }] });
    const msgs = parse.mock.calls[0]![0].messages;
    expect(msgs.map((m: { role: string }) => m.role)).toEqual(['user', 'assistant', 'user']);
    expect(msgs[1].content).toContain('Open the Quote tab.');
    expect(historyMessages(Array.from({ length: 9 }, (_, i) => ({ q: `q${i}`, a: `a${i}` })))).toHaveLength(12);
  });
  it('the question is fenced and capped', () => {
    const p = helpPrompt('a'.repeat(3000), null, null);
    expect(p).toContain('<question>');
    expect(p.length).toBeLessThan(2100);
  });
  it('the guide keeps the PEE rule', () => {
    expect(HELP_GUIDE).toMatch(/signed and sealed by a licensed PEE/);
  });
  it('the guide covers the newer supplier features', () => {
    for (const s of ['Upload your price list', 'Upload price list', 'Add products from a datasheet', 'Datasheets on hold', 'checked automatically', 'Add your price to it', 'add shipping', 'Ask ARMINO4']) {
      expect(HELP_GUIDE).toContain(s);
    }
  });
  it('the guide gives the string fuse and wire rules the engine uses', () => {
    expect(HELP_GUIDE).toContain(`Isc 15.6 A × 1.56 = 24.3 A, so ${stringFuseA({ iscA: 15.6 })} A`);
    expect(HELP_GUIDE).toContain(`PV wire: ${PV_CABLE_MM2} mm²`);
    for (const [mm2, a] of THHN_A.filter(([m]) => m >= 14 && m <= 38)) expect(HELP_GUIDE).toContain(`${mm2} mm² up to ${a} A`);
    for (const [mm2, a] of BATTERY_CABLE_A.filter(([m]) => m >= 70 && m <= 150)) expect(HELP_GUIDE).toContain(`${mm2} mm² ${a} A`);
    for (const a of [100, 200, 300, 400]) expect(HELP_GUIDE).toContain(`${a} A ${egcMm2(a) < 10 ? egcMm2(a).toFixed(1) : egcMm2(a)} mm²`);
  });
});
