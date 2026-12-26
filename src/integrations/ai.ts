import type { AiFailure, AiProvider, AiProviderKind, AiStats } from '../domain/types';

/**
 * The assistant's connection to a model: a server on this computer (LM Studio, Ollama, Magnitude) or an
 * outside service that speaks the OpenAI chat API. This file and `github.ts` are the only places in the
 * app that reach the network. Nothing is sent unless the person switched the assistant on, chose
 * a provider and pressed a button; for an outside service they must also have agreed to it.
 *
 * The defaults and the handling of servers follow what was learned in the owner's Aether browser project
 * (PROJECT-DARK, MIT licence): addresses, the /v1 path rule, usage in the stream, reasoning kept apart.
 */

declare const __AI_HOSTS__: string[];

export const DEFAULT_BASE_URLS: Record<AiProviderKind, string> = {
  // 127.0.0.1 rather than localhost: localhost may resolve to ::1 first, while these servers listen on IPv4.
  lmstudio: 'http://127.0.0.1:1234/v1',
  ollama: 'http://127.0.0.1:11434/v1',
  magnitude: 'http://127.0.0.1:10100/inference/v1',
  openai: 'https://api.openai.com/v1',
  openrouter: 'https://openrouter.ai/api/v1',
  custom: 'http://127.0.0.1:8000/v1',
};
export const KEY_REQUIRED: Record<AiProviderKind, boolean> = { lmstudio: false, ollama: false, magnitude: false, openai: true, openrouter: true, custom: false };
export const PROVIDER_KINDS: readonly AiProviderKind[] = ['lmstudio', 'ollama', 'magnitude', 'openai', 'openrouter', 'custom'];

/** Outside services the build's security policy lets the app reach; the owner may add hosts when building. */
export const allowedHosts = (): string[] => (typeof __AI_HOSTS__ === 'undefined' ? [] : __AI_HOSTS__);

export type AiErrorKind = AiFailure;
export class AiError extends Error {
  constructor(public readonly kind: AiErrorKind, public readonly detail = '') {
    super(`ai-${kind}`);
  }
}

/** True for a server on this very computer. Only such an address counts as local: nothing leaves the device. */
export function isLocal(baseUrl: string): boolean {
  try {
    const host = new URL(baseUrl).hostname;
    return host === 'localhost' || host === '127.0.0.1';
  } catch {
    return false;
  }
}

/**
 * Checks an address and returns it without a trailing slash. An outside service must use HTTPS and be on the
 * list the build allows; plain HTTP is taken only for this computer. Throws `address` or `blocked`.
 */
export function checkBaseUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new AiError('address');
  }
  if (url.username || url.password || (url.protocol !== 'http:' && url.protocol !== 'https:')) throw new AiError('address');
  const base = `${url.origin}${url.pathname}`.replace(/\/+$/, '');
  if (isLocal(base)) return base;
  if (url.protocol !== 'https:') throw new AiError('address');
  if (!allowedHosts().includes(url.origin)) throw new AiError('blocked', url.origin);
  return base;
}

/** Where the API lives: an address typed without a path gets the usual one for that kind of server. */
export function apiBase(kind: AiProviderKind, baseUrl: string): string {
  const base = checkBaseUrl(baseUrl);
  const path = new URL(base).pathname;
  if (path !== '' && path !== '/') return base;
  return kind === 'magnitude' ? `${base}/inference/v1` : kind === 'openrouter' ? `${base}/api/v1` : `${base}/v1`;
}

export interface AiAccess {
  /** The assistant is switched on in the settings. */
  enabled: boolean;
  provider: AiProvider;
  key: string;
  fetcher?: typeof fetch;
}

export interface AiTurn {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

const headers = (key: string, body: boolean): Record<string, string> => ({
  Accept: 'application/json',
  ...(body ? { 'Content-Type': 'application/json' } : {}),
  ...(key ? { Authorization: `Bearer ${key}` } : {}),
});

function gate(access: AiAccess): string {
  if (!access.enabled) throw new AiError('off');
  const base = apiBase(access.provider.kind, access.provider.baseUrl);
  // Nothing goes to an outside service until the person has agreed to that for this provider.
  if (!isLocal(base) && !access.provider.consent) throw new AiError('consent');
  return base;
}

async function failure(response: Response): Promise<AiError> {
  let detail = '';
  try {
    const body = (await response.json()) as { error?: { message?: unknown } | string };
    const message = typeof body.error === 'string' ? body.error : body.error?.message;
    if (typeof message === 'string') detail = message.replace(/\s+/g, ' ').trim().slice(0, 200);
  } catch {
    // An answer that is not JSON has nothing more to tell.
  }
  if (response.status === 401 || response.status === 403) return new AiError('auth', detail);
  if (response.status === 404 || response.status === 400 || response.status === 422) return new AiError('model', detail);
  if (response.status === 429) return new AiError('limit', detail);
  return new AiError('answer', detail || String(response.status));
}

/** Runs a request that gives up after the given time and when the person stops it. */
async function send(url: string, init: RequestInit, access: AiAccess, timeoutMs: number, signal?: AbortSignal): Promise<{ response: Response; touch: () => void; done: () => void; timedOut: () => boolean; ended: AbortSignal }> {
  const control = new AbortController();
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const touch = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      timedOut = true;
      control.abort();
    }, timeoutMs);
  };
  const stop = () => control.abort();
  signal?.addEventListener('abort', stop);
  const done = () => {
    clearTimeout(timer);
    signal?.removeEventListener('abort', stop);
  };
  touch();
  try {
    const response = await (access.fetcher ?? fetch)(url, { ...init, signal: control.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
    return { response, touch, done, timedOut: () => timedOut, ended: control.signal };
  } catch {
    done();
    throw new AiError(signal?.aborted ? 'stopped' : timedOut ? 'timeout' : 'network');
  }
}

/** Asks the server which models it has. Sends nothing about the person: only the key, if there is one. */
export async function listModels(access: AiAccess): Promise<string[]> {
  if (!access.enabled) throw new AiError('off');
  const base = apiBase(access.provider.kind, access.provider.baseUrl);
  const { response, done } = await send(`${base}/models`, { method: 'GET', headers: headers(access.key, false) }, access, Math.min(access.provider.timeoutSec, 30) * 1000);
  try {
    if (!response.ok) throw await failure(response);
    const body = (await response.json().catch(() => null)) as { data?: unknown } | null;
    const list = Array.isArray(body?.data) ? body.data : Array.isArray(body) ? body : null;
    if (!list) throw new AiError('answer');
    return list.map((m) => (typeof m === 'object' && m !== null && typeof (m as { id?: unknown }).id === 'string' ? ((m as { id: string }).id).slice(0, 200) : '')).filter(Boolean).slice(0, 500).sort((a, b) => a.localeCompare(b));
  } finally {
    done();
  }
}

interface Part {
  text?: string;
  reasoning?: string;
  tokens?: number;
  error?: string;
  done?: boolean;
}

/** Reads one event of a streamed answer. */
export function parseEvent(data: string): Part {
  if (data === '[DONE]') return { done: true };
  let json: Record<string, unknown>;
  try {
    json = JSON.parse(data) as Record<string, unknown>;
  } catch {
    return {};
  }
  if (json.error) {
    const error = json.error as { message?: unknown } | string;
    return { error: (typeof error === 'string' ? error : typeof error.message === 'string' ? error.message : 'error').slice(0, 200) };
  }
  const choice = (json.choices as { delta?: { content?: unknown; reasoning_content?: unknown; reasoning?: unknown } }[] | undefined)?.[0];
  const usage = json.usage as { completion_tokens?: unknown } | undefined;
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  return {
    ...(str(choice?.delta?.content) ? { text: str(choice?.delta?.content) } : {}),
    ...(str(choice?.delta?.reasoning_content) || str(choice?.delta?.reasoning) ? { reasoning: str(choice?.delta?.reasoning_content) || str(choice?.delta?.reasoning) } : {}),
    ...(typeof usage?.completion_tokens === 'number' ? { tokens: usage.completion_tokens } : {}),
  };
}

/** About 3.5 characters to a token for mixed text; used only when the server did not count. */
export const estimateTokens = (text: string) => Math.max(1, Math.ceil(text.length / 3.5));

export interface ChatOptions {
  signal?: AbortSignal;
  /** Called with every new piece of the answer as it arrives. */
  onText?: (piece: string) => void;
  now?: () => number;
}

/**
 * Sends a conversation and returns the answer with its speed. With streaming on, the answer arrives in
 * pieces. Stopping keeps what has arrived: the error then carries the text so far in `detail`.
 */
export async function chat(access: AiAccess, turns: AiTurn[], options: ChatOptions = {}): Promise<{ text: string; stats: AiStats }> {
  const base = gate(access);
  const { provider } = access;
  if (!provider.model.trim()) throw new AiError('model');
  const now = options.now ?? (() => performance.now());
  const body = (usage: boolean) =>
    JSON.stringify({
      model: provider.model,
      messages: turns,
      stream: provider.stream,
      ...(provider.temperature === null ? {} : { temperature: provider.temperature }),
      // OpenAI's own API renamed the limit; other servers keep the old name.
      ...(provider.maxTokens === null ? {} : { [provider.kind === 'openai' ? 'max_completion_tokens' : 'max_tokens']: provider.maxTokens }),
      ...(provider.stream && usage ? { stream_options: { include_usage: true } } : {}),
    });
  const post = (usage: boolean) => send(`${base}/chat/completions`, { method: 'POST', headers: headers(access.key, true), body: body(usage) }, access, provider.timeoutSec * 1000, options.signal);
  const started = now();
  let call = await post(true);
  if (!call.response.ok && provider.stream && (call.response.status === 400 || call.response.status === 422)) {
    // Some servers refuse the request for token counts; the same question is asked once more without it.
    const refused = await call.response.clone().text().catch(() => '');
    if (/stream_options|include_usage/i.test(refused)) {
      call.done();
      call = await post(false);
    }
  }
  const { response, touch, done, timedOut, ended } = call;
  let text = '';
  let first: number | undefined;
  // When the model began to work: a reasoning model thinks before the first word of the answer.
  let began: number | undefined;
  let counted: number | undefined;
  const add = (piece: string) => {
    if (!piece) return;
    if (first === undefined) first = now();
    text += piece;
    options.onText?.(piece);
  };
  try {
    if (!response.ok) throw await failure(response);
    if (!provider.stream || !response.body) {
      const whole = (await response.json().catch(() => null)) as { choices?: { message?: { content?: unknown } }[]; usage?: { completion_tokens?: unknown } } | null;
      const content = whole?.choices?.[0]?.message?.content;
      if (typeof content !== 'string') throw new AiError('answer');
      add(content);
      if (typeof whole?.usage?.completion_tokens === 'number') counted = whole.usage.completion_tokens;
    } else {
      const reader = response.body.getReader();
      // A stop or the time limit ends the reading at once, whatever the server is doing.
      const cancel = () => void reader.cancel().catch(() => undefined);
      ended.addEventListener('abort', cancel);
      if (ended.aborted) cancel();
      const decoder = new TextDecoder();
      let buffer = '';
      let finished = false;
      while (!finished) {
        const { done: end, value } = await reader.read();
        if (end) break;
        touch();
        buffer += decoder.decode(value, { stream: true });
        let at = buffer.indexOf('\n');
        while (at >= 0) {
          const row = buffer.slice(0, at).trim();
          buffer = buffer.slice(at + 1);
          at = buffer.indexOf('\n');
          if (!row.startsWith('data:')) continue;
          const part = parseEvent(row.slice(5).trim());
          if (part.error) throw new AiError('answer', part.error);
          if ((part.text || part.reasoning) && began === undefined) began = now();
          if (part.text) add(part.text);
          if (part.tokens !== undefined) counted = part.tokens;
          if (part.done) finished = true;
        }
      }
      if (ended.aborted) throw new AiError(options.signal?.aborted ? 'stopped' : 'timeout', text);
    }
  } catch (error) {
    if (error instanceof AiError) throw error;
    // Whatever arrived before the stop or the break is handed back, so it is not lost.
    throw new AiError(options.signal?.aborted ? 'stopped' : timedOut() ? 'timeout' : 'network', text);
  } finally {
    done();
  }
  if (!text.trim()) throw new AiError('answer');
  const end = now();
  const tokens = counted ?? estimateTokens(text);
  // Without streaming the whole answer arrives at once, so the speed is counted over the whole wait.
  const generation = Math.max(1, end - (provider.stream && response.body ? (began ?? first ?? started) : started));
  return { text, stats: { model: provider.model, ttftMs: Math.round((first ?? end) - started), ms: Math.round(end - started), tokens, estimated: counted === undefined, tps: Math.round((tokens / generation) * 10000) / 10 } };
}
