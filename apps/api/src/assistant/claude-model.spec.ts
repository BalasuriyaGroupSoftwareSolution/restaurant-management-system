import Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it, vi } from 'vitest';
import { ClaudeAssistantModel } from './claude-model.js';

/** A stand-in client: records the request and returns a scripted reply. */
function fakeClient(reply: unknown, fail?: Error) {
  const create = vi.fn(async () => {
    if (fail) throw fail;
    return reply;
  });
  return { client: { beta: { messages: { create } } } as unknown as Anthropic, create };
}

describe('ClaudeAssistantModel', () => {
  it('sends the tools and history, keeps thinking blocks for the next turn, and maps tool calls', async () => {
    const thinking = { type: 'thinking', thinking: '', signature: 'sig' };
    const { client, create } = fakeClient({ stop_reason: 'tool_use', content: [thinking, { type: 'tool_use', id: 't1', name: 'sales_summary', input: { from: '2026-12-01' } }] });
    const m = new ClaudeAssistantModel(client);
    const tool = { name: 'sales_summary', description: 'Sales', input_schema: { type: 'object' as const, properties: {}, additionalProperties: false as const } };
    const turn = await m.turn({ system: 'S', tools: [tool], messages: [{ role: 'user', content: 'How are sales?' }] });
    expect(turn.stopReason).toBe('tool_use');
    expect(turn.content).toEqual([{ type: 'opaque', block: thinking }, { type: 'tool_use', id: 't1', name: 'sales_summary', input: { from: '2026-12-01' } }]);
    const req = (create.mock.calls as unknown[][])[0]![0] as Record<string, unknown>;
    expect(req).toMatchObject({ model: 'claude-opus-5-5', system: 'S', tools: [tool], fallbacks: 'default', betas: ['server-side-fallback-2026-07-01'] });
    expect(req).not.toHaveProperty('thinking');

    // The next turn sends the thinking block back exactly as it came.
    const { client: c2, create: create2 } = fakeClient({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'Up 5%.' }] });
    const m2 = new ClaudeAssistantModel(c2);
    const done = await m2.turn({ system: 'S', tools: [tool], messages: [{ role: 'user', content: 'Q' }, { role: 'assistant', content: turn.content }, { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: '{}' }] }] });
    expect(done).toEqual({ stopReason: 'end_turn', content: [{ type: 'text', text: 'Up 5%.' }] });
    const sent = ((create2.mock.calls as unknown[][])[0]![0] as { messages: { content: unknown }[] }).messages[1]!.content as unknown[];
    expect(sent[0]).toBe(thinking);
  });

  it('passes a refusal through and turns API errors into a plain message', async () => {
    const { client } = fakeClient({ stop_reason: 'refusal', content: [] });
    expect((await new ClaudeAssistantModel(client).turn({ system: 'S', tools: [], messages: [{ role: 'user', content: 'Q' }] })).stopReason).toBe('refusal');
    const err = new Anthropic.RateLimitError(429, { type: 'error', error: { type: 'rate_limit_error', message: 'slow down' } }, 'slow down', new Headers());
    const { client: busy } = fakeClient(null, err);
    await expect(new ClaudeAssistantModel(busy).turn({ system: 'S', tools: [], messages: [{ role: 'user', content: 'Q' }] })).rejects.toThrow('busy');
  });
});
