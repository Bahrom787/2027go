import { createServer, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * A stand-in for a model server on this computer (LM Studio, Ollama): a real HTTP server that speaks the
 * OpenAI chat API and streams its answer piece by piece. It holds no model; the scenario says what it answers.
 */
export interface LlmCall {
  method: string;
  path: string;
  authorization: string | undefined;
  body: { model?: string; stream?: boolean; messages?: { role: string; content: string }[]; [key: string]: unknown } | null;
}

export interface LlmReply {
  /** Pieces of the answer, sent one event at a time. */
  pieces: string[];
  /** Milliseconds between pieces. */
  delayMs?: number;
  /** Keep the answer open after the pieces, as a model that is still generating, until `release()` or the client leaves. */
  hold?: boolean;
  /** Answer with this status and message instead. */
  fail?: { status: number; message: string };
  /** Report this many tokens at the end of the stream. */
  tokens?: number;
}

export interface Llm {
  /** Base address to put in the app's settings. */
  url: string;
  origin: string;
  calls: LlmCall[];
  /** How many answers the client abandoned before they ended. */
  abandoned: () => number;
  reply: (next: LlmReply) => void;
  release: () => void;
  close: () => Promise<void>;
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type, accept',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Private-Network': 'true',
};

export async function startLlm(models: string[] = ['qwen3-local', 'gemma-local'], first: LlmReply = { pieces: ['Готово.'] }): Promise<Llm> {
  const calls: LlmCall[] = [];
  let next = first;
  let abandoned = 0;
  const held = new Set<ServerResponse>();
  const server = createServer((request, response) => {
    const path = new URL(request.url ?? '/', 'http://127.0.0.1').pathname;
    if (request.method === 'OPTIONS') {
      response.writeHead(204, CORS).end();
      return;
    }
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      let body: LlmCall['body'] = null;
      try {
        body = text ? (JSON.parse(text) as LlmCall['body']) : null;
      } catch {
        body = null;
      }
      calls.push({ method: request.method ?? '', path, authorization: request.headers.authorization, body });
      const json = (status: number, value: unknown) => response.writeHead(status, { ...CORS, 'Content-Type': 'application/json' }).end(JSON.stringify(value));
      if (request.method === 'GET' && path === '/v1/models') return json(200, { object: 'list', data: models.map((id) => ({ id, object: 'model' })) });
      if (request.method !== 'POST' || path !== '/v1/chat/completions') return json(404, { error: { message: 'Not found' } });
      const reply = next;
      if (reply.fail) return json(reply.fail.status, { error: { message: reply.fail.message } });
      if (!body?.stream) return json(200, { choices: [{ message: { role: 'assistant', content: reply.pieces.join('') } }], usage: { completion_tokens: reply.tokens ?? 5 } });
      response.writeHead(200, { ...CORS, 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
      let ended = false;
      response.on('close', () => {
        if (!ended) abandoned++;
        held.delete(response);
      });
      const finish = () => {
        if (ended || response.destroyed) return;
        ended = true;
        if (reply.tokens !== undefined) response.write(`data: ${JSON.stringify({ choices: [], usage: { completion_tokens: reply.tokens } })}\n\n`);
        response.end('data: [DONE]\n\n');
      };
      const send = (i: number) => {
        if (response.destroyed) return;
        if (i >= reply.pieces.length) {
          if (reply.hold) held.add(response);
          else finish();
          return;
        }
        response.write(`data: ${JSON.stringify({ choices: [{ delta: { content: reply.pieces[i] } }] })}\n\n`);
        setTimeout(() => send(i + 1), reply.delayMs ?? 5);
      };
      (response as ServerResponse & { finishAnswer?: () => void }).finishAnswer = finish;
      send(0);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const origin = `http://127.0.0.1:${port}`;
  return {
    url: `${origin}/v1`,
    origin,
    calls,
    abandoned: () => abandoned,
    reply: (reply) => {
      next = reply;
    },
    release: () => {
      for (const response of held) (response as ServerResponse & { finishAnswer?: () => void }).finishAnswer?.();
    },
    close: () =>
      new Promise<void>((resolve) => {
        for (const response of held) response.destroy();
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
