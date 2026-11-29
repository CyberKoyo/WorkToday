import { describe, it, expect, vi } from 'vitest';
import { generate, keyWorks } from '../../src/gemini/parseResume';
import { jsonSchema } from '../../src/gemini/claude';

const KEY = 'sk-ant-api03-test';
const message = (text: string, stop = 'end_turn') => new Response(JSON.stringify({
  id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-5', stop_reason: stop, stop_sequence: null,
  content: [{ type: 'text', text }], usage: { input_tokens: 1, output_tokens: 1 },
}), { status: 200, headers: { 'content-type': 'application/json' } });
const SCHEMA = { type: 'OBJECT', required: ['answers'], properties: { answers: { type: 'ARRAY', items: { type: 'STRING' } } } };

describe('Claude key', () => {
  it('sends the same request to Claude, as content blocks and JSON Schema, and returns its JSON text', async () => {
    const f = vi.fn().mockResolvedValue(message('{"answers":["Yes"]}'));
    const pdf = { inline_data: { mime_type: 'application/pdf', data: 'JVBERg==' } };
    const txt = { inline_data: { mime_type: 'text/plain', data: btoa('Ada Lovelace') } };
    expect(await generate(KEY, [pdf, txt, { text: 'Answer these.' }], SCHEMA, f)).toBe('{"answers":["Yes"]}');
    const [url, init] = f.mock.calls[0]!;
    expect(String(url)).toMatch(/^https:\/\/api\.anthropic\.com\/v1\/messages/);
    const headers = init.headers as Headers;
    expect(headers.get('authorization')).toBe(`Bearer ${KEY}`);
    expect(headers.get('anthropic-dangerous-direct-browser-access')).toBe('true');
    const body = JSON.parse(init.body);
    expect(body.model).toBe('claude-opus-5-5');
    expect(body.output_config.format).toEqual({ type: 'json_schema', schema: {
      type: 'object', required: ['answers'], additionalProperties: false, properties: { answers: { type: 'array', items: { type: 'string' } } } } });
    expect(body.messages[0].content).toEqual([
      { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: 'JVBERg==' } },
      { type: 'document', source: { type: 'text', media_type: 'text/plain', data: 'Ada Lovelace' } },
      { type: 'text', text: 'Answer these.' },
    ]);
  });
  it('names a rejected key and a refusal', async () => {
    const denied = () => new Response(JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }), { status: 401, headers: { 'content-type': 'application/json' } });
    await expect(generate(KEY, [{ text: 'x' }], SCHEMA, vi.fn().mockImplementation(async () => denied()))).rejects.toThrow('Claude rejected the API key.');
    await expect(generate(KEY, [{ text: 'x' }], SCHEMA, vi.fn().mockResolvedValue(message('', 'refusal')))).rejects.toThrow('Claude declined');
    expect(await keyWorks(KEY, vi.fn().mockImplementation(async () => denied()))).toBe(false);
  });
  it('closes every object in the schema', () => {
    expect(jsonSchema({ type: 'ARRAY', items: { type: 'OBJECT', properties: { a: { type: 'BOOLEAN' } }, required: ['a'] } }))
      .toEqual({ type: 'array', items: { type: 'object', properties: { a: { type: 'boolean' } }, required: ['a'], additionalProperties: false } });
  });
});
