import { describe, expect, it, vi } from 'vitest';
import type { AiProvider } from '../domain/types';
import { type AiError, allowedHosts, apiBase, chat, checkBaseUrl, DEFAULT_BASE_URLS, estimateTokens, isLocal, listModels, parseEvent, PROVIDER_KINDS } from './ai';

const provider = (over: Partial<AiProvider> = {}): AiProvider => ({ id: 'p', kind: 'lmstudio', name: 'LM Studio', baseUrl: 'http://127.0.0.1:1234/v1', model: 'qwen', temperature: null, maxTokens: null, timeoutSec: 30, stream: true, consent: false, ...over });
const outside = (over: Partial<AiProvider> = {}) => provider({ kind: 'openrouter', name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', ...over });

/** A streamed answer: the pieces arrive one event at a time, like from a real server. */
function sse(events: string[], options: { hang?: boolean } = {}): Response {
  const encoder = new TextEncoder();
  let i = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (i < events.length) controller.enqueue(encoder.encode(`data: ${events[i++]}\n\n`));
      else if (!options.hang) controller.close();
      // With `hang` the stream stays open and silent, as a server that stopped answering.
    },
  });
  return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
}
const delta = (content: string) => JSON.stringify({ choices: [{ delta: { content } }] });

function fake(handler: (url: string, init: RequestInit) => Response | Promise<Response>) {
  const calls: { url: string; init: RequestInit; body: Record<string, unknown> | null }[] = [];
  const fetcher = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    calls.push({ url: String(input), init, body: typeof init.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : null });
    const signal = init.signal;
    const answer = await handler(String(input), init);
    if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
    return answer;
  }) as unknown as typeof fetch;
  return { fetcher, calls };
}

describe('where the assistant may send requests', () => {
  it('counts only this very computer as local', () => {
    expect(isLocal('http://127.0.0.1:1234/v1')).toBe(true);
    expect(isLocal('http://localhost:11434')).toBe(true);
    expect(isLocal('http://192.168.1.20:1234/v1')).toBe(false);
    expect(isLocal('https://127.0.0.1.example.org/v1')).toBe(false);
    expect(isLocal('not an address')).toBe(false);
  });

  it('takes plain http only for this computer and https only for the services the build allows', () => {
    expect(allowedHosts()).toEqual(expect.arrayContaining(['https://api.openai.com', 'https://openrouter.ai']));
    expect(checkBaseUrl(' http://127.0.0.1:1234/v1/ ')).toBe('http://127.0.0.1:1234/v1');
    expect(checkBaseUrl('https://openrouter.ai/api/v1')).toBe('https://openrouter.ai/api/v1');
    const kind = (url: string) => {
      try {
        checkBaseUrl(url);
        return 'ok';
      } catch (error) {
        return (error as AiError).kind;
      }
    };
    expect(kind('http://192.168.1.20:1234/v1')).toBe('address');
    expect(kind('http://api.openai.com/v1')).toBe('address');
    expect(kind('https://evil.example.org/v1')).toBe('blocked');
    expect(kind('https://openrouter.ai.evil.example.org/v1')).toBe('blocked');
    expect(kind('https://user:pass@openrouter.ai/api/v1')).toBe('address');
    expect(kind('ftp://127.0.0.1/v1')).toBe('address');
    expect(kind('javascript:alert(1)')).toBe('address');
    expect(kind('')).toBe('address');
  });

  it('adds the usual path to an address typed without one', () => {
    expect(apiBase('lmstudio', 'http://127.0.0.1:1234')).toBe('http://127.0.0.1:1234/v1');
    expect(apiBase('ollama', 'http://localhost:11434/')).toBe('http://localhost:11434/v1');
    expect(apiBase('magnitude', 'http://127.0.0.1:10100')).toBe('http://127.0.0.1:10100/inference/v1');
    expect(apiBase('openrouter', 'https://openrouter.ai')).toBe('https://openrouter.ai/api/v1');
    expect(apiBase('custom', 'http://127.0.0.1:8080/api/v2')).toBe('http://127.0.0.1:8080/api/v2');
    for (const kind of PROVIDER_KINDS) expect(apiBase(kind, DEFAULT_BASE_URLS[kind])).toBe(DEFAULT_BASE_URLS[kind]);
  });
});

describe('talking to a model', () => {
  const turns = [{ role: 'system' as const, content: 'Правила' }, { role: 'user' as const, content: 'Привет' }];

  it('makes no request at all while the assistant is off', async () => {
    const { fetcher, calls } = fake(() => sse([delta('x'), '[DONE]']));
    await expect(chat({ enabled: false, provider: provider(), key: '', fetcher }, turns)).rejects.toMatchObject({ kind: 'off' });
    await expect(listModels({ enabled: false, provider: provider(), key: '', fetcher })).rejects.toMatchObject({ kind: 'off' });
    expect(calls).toEqual([]);
  });

  it('sends nothing to an outside service without the person\'s agreement for that service', async () => {
    const { fetcher, calls } = fake(() => sse([delta('x'), '[DONE]']));
    await expect(chat({ enabled: true, provider: outside(), key: 'k'.repeat(20), fetcher }, turns)).rejects.toMatchObject({ kind: 'consent' });
    expect(calls).toEqual([]);
    await chat({ enabled: true, provider: outside({ consent: true }), key: 'k'.repeat(20), fetcher }, turns);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('https://openrouter.ai/api/v1/chat/completions');
  });

  it('never sends to an address outside the allowed list, even with an agreement', async () => {
    const { fetcher, calls } = fake(() => sse([delta('x'), '[DONE]']));
    await expect(chat({ enabled: true, provider: outside({ baseUrl: 'https://evil.example.org/v1', consent: true }), key: '', fetcher }, turns)).rejects.toMatchObject({ kind: 'blocked' });
    await expect(chat({ enabled: true, provider: provider({ baseUrl: 'http://192.168.1.5:1234/v1' }), key: '', fetcher }, turns)).rejects.toMatchObject({ kind: 'address' });
    expect(calls).toEqual([]);
  });

  it('streams an answer piece by piece and reports its speed', async () => {
    let clock = 0;
    const { fetcher, calls } = fake(() => sse([delta('При'), delta('вет'), JSON.stringify({ choices: [], usage: { completion_tokens: 40 } }), '[DONE]']));
    const pieces: string[] = [];
    const result = await chat({ enabled: true, provider: provider({ temperature: 0.4, maxTokens: 500 }), key: '', fetcher }, turns, { onText: (p) => pieces.push(p), now: () => (clock += 500) });
    expect(pieces).toEqual(['При', 'вет']);
    expect(result.text).toBe('Привет');
    expect(result.stats).toMatchObject({ model: 'qwen', tokens: 40, estimated: false });
    expect(result.stats.ttftMs).toBeGreaterThan(0);
    expect(result.stats.tps).toBeGreaterThan(0);
    const call = calls[0]!;
    expect(call.url).toBe('http://127.0.0.1:1234/v1/chat/completions');
    expect(call.init.method).toBe('POST');
    expect(call.init.credentials).toBe('omit');
    expect(call.init.referrerPolicy).toBe('no-referrer');
    expect(call.body).toEqual({ model: 'qwen', messages: turns, stream: true, temperature: 0.4, max_tokens: 500, stream_options: { include_usage: true } });
    // No key was given, so no Authorization header is sent.
    expect(Object.keys(call.init.headers as object)).not.toContain('Authorization');
  });

  it('sends the key only as a Bearer header, and names the limit the way OpenAI\'s own API does', async () => {
    const { fetcher, calls } = fake(() => sse([delta('ok'), '[DONE]']));
    await chat({ enabled: true, provider: provider({ kind: 'openai', baseUrl: 'https://api.openai.com/v1', consent: true, maxTokens: 300 }), key: 'sk-test-key-0123456789', fetcher }, turns);
    const call = calls[0]!;
    expect((call.init.headers as Record<string, string>).Authorization).toBe('Bearer sk-test-key-0123456789');
    expect(call.body).toMatchObject({ max_completion_tokens: 300 });
    expect(call.body).not.toHaveProperty('max_tokens');
    expect(call.url).not.toContain('sk-test');
    expect(JSON.stringify(call.body)).not.toContain('sk-test');
  });

  it('estimates the token count when the server does not report it, and says so', async () => {
    const { fetcher } = fake(() => sse([delta('Ответ без подсчёта токенов'), '[DONE]']));
    const result = await chat({ enabled: true, provider: provider(), key: '', fetcher }, turns);
    expect(result.stats.estimated).toBe(true);
    expect(result.stats.tokens).toBe(estimateTokens('Ответ без подсчёта токенов'));
  });

  it('asks again without the token-count option when a server refuses it', async () => {
    const { fetcher, calls } = fake((_url, init) => (String(init.body).includes('stream_options') ? new Response('{"error":{"message":"Unknown field: stream_options"}}', { status: 400 }) : sse([delta('ok'), '[DONE]'])));
    const result = await chat({ enabled: true, provider: provider(), key: '', fetcher }, turns);
    expect(result.text).toBe('ok');
    expect(calls).toHaveLength(2);
    expect(calls[1]!.body).not.toHaveProperty('stream_options');
  });

  it('reads a whole answer when streaming is off', async () => {
    const { fetcher, calls } = fake(() => new Response(JSON.stringify({ choices: [{ message: { content: 'Целый ответ' } }], usage: { completion_tokens: 7 } }), { status: 200 }));
    const result = await chat({ enabled: true, provider: provider({ stream: false }), key: '', fetcher }, turns);
    expect(result).toMatchObject({ text: 'Целый ответ', stats: { tokens: 7, estimated: false } });
    expect(calls[0]!.body).toMatchObject({ stream: false });
    expect(calls[0]!.body).not.toHaveProperty('stream_options');
  });

  it('stops when the person stops it and hands back what had arrived', async () => {
    const control = new AbortController();
    const { fetcher } = fake(() => sse([delta('Начало ответа')], { hang: true }));
    const pieces: string[] = [];
    const run = chat({ enabled: true, provider: provider(), key: '', fetcher }, turns, { signal: control.signal, onText: (p) => { pieces.push(p); control.abort(); } });
    await expect(run).rejects.toMatchObject({ kind: 'stopped', detail: 'Начало ответа' });
    expect(pieces).toEqual(['Начало ответа']);
  });

  it('gives up after the time allowed and says it was the time', async () => {
    vi.useFakeTimers();
    try {
      const { fetcher } = fake(() => sse([delta('Нач')], { hang: true }));
      const run = chat({ enabled: true, provider: provider({ timeoutSec: 5 }), key: '', fetcher }, turns);
      const caught = run.catch((error: unknown) => error);
      await vi.advanceTimersByTimeAsync(6000);
      expect(await caught).toMatchObject({ kind: 'timeout', detail: 'Нач' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('turns the server\'s refusals into plain reasons', async () => {
    const answer = async (status: number, body = '{"error":{"message":"  why   it failed "}}') => {
      const { fetcher } = fake(() => new Response(body, { status }));
      return chat({ enabled: true, provider: provider(), key: '', fetcher }, turns).catch((error: unknown) => error);
    };
    expect(await answer(401)).toMatchObject({ kind: 'auth', detail: 'why it failed' });
    expect(await answer(404)).toMatchObject({ kind: 'model' });
    expect(await answer(429)).toMatchObject({ kind: 'limit' });
    expect(await answer(500, 'not json')).toMatchObject({ kind: 'answer', detail: '500' });
    const { fetcher } = fake(() => {
      throw new TypeError('Failed to fetch');
    });
    await expect(chat({ enabled: true, provider: provider(), key: '', fetcher }, turns)).rejects.toMatchObject({ kind: 'network' });
    const empty = fake(() => sse(['[DONE]']));
    await expect(chat({ enabled: true, provider: provider(), key: '', fetcher: empty.fetcher }, turns)).rejects.toMatchObject({ kind: 'answer' });
    const noModel = fake(() => sse([delta('x')]));
    await expect(chat({ enabled: true, provider: provider({ model: ' ' }), key: '', fetcher: noModel.fetcher }, turns)).rejects.toMatchObject({ kind: 'model' });
    expect(noModel.calls).toEqual([]);
  });

  it('an error inside the stream ends the answer', async () => {
    const { fetcher } = fake(() => sse([delta('Нач'), JSON.stringify({ error: { message: 'model crashed' } })]));
    await expect(chat({ enabled: true, provider: provider(), key: '', fetcher }, turns)).rejects.toMatchObject({ kind: 'answer', detail: 'model crashed' });
  });

  it('lists the server\'s models with a GET that carries nothing about the person', async () => {
    const { fetcher, calls } = fake(() => new Response(JSON.stringify({ data: [{ id: 'qwen3' }, { id: 'gemma' }, { id: 5 }, null, { id: 'x'.repeat(400) }] }), { status: 200 }));
    const models = await listModels({ enabled: true, provider: provider(), key: '', fetcher });
    expect(models).toEqual(['gemma', 'qwen3', 'x'.repeat(200)]);
    expect(calls[0]!.url).toBe('http://127.0.0.1:1234/v1/models');
    expect(calls[0]!.init.method).toBe('GET');
    expect(calls[0]!.init.body).toBeUndefined();
    const bad = fake(() => new Response('{"oops":1}', { status: 200 }));
    await expect(listModels({ enabled: true, provider: provider(), key: '', fetcher: bad.fetcher })).rejects.toMatchObject({ kind: 'answer' });
  });
});

describe('reading a streamed event', () => {
  it('reads text, reasoning, token counts, errors and the end mark, and ignores noise', () => {
    expect(parseEvent('[DONE]')).toEqual({ done: true });
    expect(parseEvent(delta('abc'))).toEqual({ text: 'abc' });
    expect(parseEvent(JSON.stringify({ choices: [{ delta: { reasoning_content: 'думаю' } }] }))).toEqual({ reasoning: 'думаю' });
    expect(parseEvent(JSON.stringify({ choices: [], usage: { completion_tokens: 12 } }))).toEqual({ tokens: 12 });
    expect(parseEvent(JSON.stringify({ error: 'bad' }))).toEqual({ error: 'bad' });
    expect(parseEvent('{broken')).toEqual({});
    expect(parseEvent(JSON.stringify({ choices: [{ delta: { content: 5 } }] }))).toEqual({});
  });
});
