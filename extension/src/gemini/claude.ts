import Anthropic from '@anthropic-ai/sdk';
import { base64ToBytes } from '../storage/fileCodec';
import { ResumeParseError } from './parseResume';

// Claude in place of Gemini, for an applicant who pastes a Claude API key (Anthropic keys start "sk-ant-"). Every
// request still goes through generate() in Gemini's shape: its parts and schema are translated here, and the reply is
// the same JSON text, so nothing that asks needs to know which model answered.
export const CLAUDE_MODEL = 'claude-opus-5-5';
export const isClaudeKey = (key: string) => key.trim().startsWith('sk-ant-');

// The applicant's own key, sent from their own browser straight to Anthropic: no server of ours holds it.
const client = (apiKey: string, fetchImpl: typeof fetch) => new Anthropic({ apiKey, dangerouslyAllowBrowser: true, fetch: fetchImpl });

type GeminiSchema = { type: string; properties?: Record<string, GeminiSchema>; required?: string[]; items?: GeminiSchema };
/** Gemini's schema dialect (OBJECT, STRING…) as JSON Schema; objects closed, as structured outputs require. */
export function jsonSchema(s: GeminiSchema): Record<string, unknown> {
  const out: Record<string, unknown> = { type: s.type.toLowerCase() };
  if (s.properties) {
    out.properties = Object.fromEntries(Object.entries(s.properties).map(([k, v]) => [k, jsonSchema(v)]));
    out.required = s.required ?? [];
    out.additionalProperties = false;
  }
  if (s.items) out.items = jsonSchema(s.items);
  return out;
}

type GeminiPart = { text: string } | { inline_data: { mime_type: string; data: string } };
/** A Gemini request part as a Claude content block: a PDF resume as a document, a Word or text one as its text. */
export function block(p: GeminiPart): Anthropic.Beta.BetaContentBlockParam {
  if ('text' in p) return { type: 'text', text: p.text };
  const { mime_type, data } = p.inline_data;
  return mime_type === 'application/pdf'
    ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data } }
    : { type: 'document', source: { type: 'text', media_type: 'text/plain', data: new TextDecoder().decode(base64ToBytes(data)) } };
}

/** generate() for a Claude key: the reply's JSON text. */
export async function claudeGenerate(apiKey: string, parts: unknown[], schema: unknown, fetchImpl: typeof fetch = fetch): Promise<string> {
  let res: Anthropic.Beta.BetaMessage;
  try {
    res = await client(apiKey, fetchImpl).beta.messages.create({
      model: CLAUDE_MODEL,
      max_tokens: 16000,
      // A safety decline is retried on the model Anthropic picks for its category, inside the same call.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { format: { type: 'json_schema', schema: jsonSchema(schema as GeminiSchema) } },
      messages: [{ role: 'user', content: (parts as GeminiPart[]).map(block) }],
    });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) throw new ResumeParseError('bad_key', 'Claude rejected the API key.');
    if (e instanceof Anthropic.RateLimitError) throw new ResumeParseError('rate_limited', 'Claude rate limit hit. Wait a minute and retry.');
    if (e instanceof Anthropic.APIConnectionError) throw new ResumeParseError('network', 'Could not reach Claude. Check your connection.');
    if (e instanceof Anthropic.APIError) throw new ResumeParseError('bad_response', `Claude error: ${e.message}`);
    throw e;
  }
  if (res.stop_reason === 'refusal') throw new ResumeParseError('bad_response', 'Claude declined this request.');
  if (res.stop_reason === 'max_tokens') throw new ResumeParseError('bad_response', 'Claude\'s answer was cut off. Try again.');
  const text = res.content.find((b) => b.type === 'text');
  return text?.type === 'text' ? text.text : '';
}

/** False only when Anthropic says the key is wrong; a network problem is not the key's fault. */
export async function claudeKeyWorks(apiKey: string, fetchImpl: typeof fetch = fetch): Promise<boolean> {
  try {
    await client(apiKey, fetchImpl).models.retrieve(CLAUDE_MODEL);
    return true;
  } catch (e) {
    return !(e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError);
  }
}
