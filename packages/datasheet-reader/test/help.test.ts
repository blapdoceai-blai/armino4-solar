import { describe, expect, it, vi } from 'vitest';
import type Anthropic from '@anthropic-ai/sdk';
import { answerHelpQuestion, helpPrompt, HelpAnswerError, HELP_GUIDE, HELP_MODEL } from '../src/index.ts';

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
  it('the question is fenced and capped', () => {
    const p = helpPrompt('a'.repeat(3000), null, null);
    expect(p).toContain('<question>');
    expect(p.length).toBeLessThan(2100);
  });
  it('the guide keeps the PEE rule', () => {
    expect(HELP_GUIDE).toMatch(/signed and sealed by a licensed PEE/);
  });
  it('the guide covers the newer supplier features', () => {
    for (const s of ['Upload your price list', 'Upload price list', 'Add products from a datasheet', 'Datasheets on hold', 'checked automatically', 'Add your price to it', 'add shipping', 'Help & feedback']) {
      expect(HELP_GUIDE).toContain(s);
    }
  });
});
