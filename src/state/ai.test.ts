import { describe, expect, it } from 'vitest';
import { AI_LIMITS } from '../domain/ai';
import { emptyData } from '../domain/defaults';
import type { AiChat, AiMessage, AiProvider, AppData } from '../domain/types';
import { reduce as reduceAt, type Action } from './reducer';

const reduce = (data: AppData, action: Action) => reduceAt(data, action, '2027-01-04');

const provider = (id: string, extra: Partial<AiProvider> = {}): AiProvider => ({ id, kind: 'lmstudio', name: id, baseUrl: 'http://127.0.0.1:1234/v1', model: 'm', temperature: null, maxTokens: null, timeoutSec: 120, stream: true, consent: false, ...extra });
const message = (id: string, role: AiMessage['role'] = 'user', text = id): AiMessage => ({ id, role, text, at: '2027-01-04T05:00:00.000Z' });
const chat = (id: string, messages: AiMessage[] = [], providerId: string | null = 'a'): AiChat => ({ id, title: id, mode: 'planner', providerId, createdAt: '2027-01-04', updatedAt: '2027-01-04', messages });

describe('the assistant\'s records', () => {
  it('starts switched off and changes nothing else when switched on', () => {
    const start = emptyData();
    expect(start.ai.enabled).toBe(false);
    const on = reduce(start, { type: 'ai/settings', patch: { enabled: true } });
    expect(on.ai.enabled).toBe(true);
    expect({ ...on, ai: start.ai }).toEqual(start);
  });

  it('the first provider added becomes the one in use; deleting it passes the choice on and keeps conversations readable', () => {
    let data: AppData = reduce(emptyData(), { type: 'ai/provider', provider: provider('a') });
    data = reduce(data, { type: 'ai/provider', provider: provider('b') });
    expect(data.ai.activeId).toBe('a');
    data = reduce(data, { type: 'ai/provider', provider: provider('a', { model: 'new', consent: true }) });
    expect(data.ai.providers.map((p) => `${p.id}:${p.model}`)).toEqual(['a:new', 'b:m']);
    data = reduce(data, { type: 'ai/chat', chat: chat('c1', [message('m1')]) });
    data = reduce(data, { type: 'ai/providerDelete', id: 'a' });
    expect(data.ai.providers.map((p) => p.id)).toEqual(['b']);
    expect(data.ai.activeId).toBe('b');
    expect(data.ai.chats[0]).toMatchObject({ id: 'c1', providerId: null });
    expect(data.ai.chats[0]!.messages).toHaveLength(1);
    data = reduce(data, { type: 'ai/providerDelete', id: 'b' });
    expect(data.ai.activeId).toBeNull();
  });

  it('keeps the newest conversations and the newest messages, within the limits', () => {
    let data = emptyData();
    for (let i = 0; i < AI_LIMITS.chats + 5; i++) data = reduce(data, { type: 'ai/chat', chat: chat(`c${i}`) });
    expect(data.ai.chats).toHaveLength(AI_LIMITS.chats);
    expect(data.ai.chats[0]!.id).toBe(`c${AI_LIMITS.chats + 4}`);
    // Saving a conversation again moves it to the top without making a second one.
    data = reduce(data, { type: 'ai/chat', chat: chat('c10', [message('m')]) });
    expect(data.ai.chats.filter((c) => c.id === 'c10')).toHaveLength(1);
    expect(data.ai.chats[0]).toMatchObject({ id: 'c10', messages: [{ id: 'm' }] });
    for (let i = 0; i < AI_LIMITS.messages + 10; i++) data = reduce(data, { type: 'ai/message', chatId: 'c10', message: message(`x${i}`, 'assistant') });
    const kept = data.ai.chats.find((c) => c.id === 'c10')!.messages;
    expect(kept).toHaveLength(AI_LIMITS.messages);
    expect(kept.at(-1)!.id).toBe(`x${AI_LIMITS.messages + 9}`);
  });

  it('a message with a known id is replaced, which is how applied suggestions are remembered', () => {
    let data = reduce(emptyData(), { type: 'ai/chat', chat: chat('c', [message('q'), message('a', 'assistant', 'Ответ')]) });
    data = reduce(data, { type: 'ai/message', chatId: 'c', message: { ...message('a', 'assistant', 'Ответ'), applied: [0, 2] } });
    expect(data.ai.chats[0]!.messages).toHaveLength(2);
    expect(data.ai.chats[0]!.messages[1]).toMatchObject({ id: 'a', applied: [0, 2] });
    // A message for a conversation that is gone is dropped.
    expect(reduce(data, { type: 'ai/message', chatId: 'none', message: message('z') })).toEqual(data);
  });

  it('deletes one conversation or all of them, and nothing but conversations', () => {
    let data = reduce(emptyData(), { type: 'ai/provider', provider: provider('a') });
    data = reduce(data, { type: 'ai/chat', chat: chat('c1') });
    data = reduce(data, { type: 'ai/chat', chat: chat('c2') });
    expect(reduce(data, { type: 'ai/chatDelete', id: 'c1' }).ai.chats.map((c) => c.id)).toEqual(['c2']);
    const cleared = reduce(data, { type: 'ai/chatsClear' });
    expect(cleared.ai.chats).toEqual([]);
    expect(cleared.ai.providers).toEqual(data.ai.providers);
  });

  it('erasing all data switches the assistant off again', () => {
    let data = reduce(emptyData(), { type: 'ai/settings', patch: { enabled: true, sensitiveConsent: true } });
    data = reduce(data, { type: 'ai/provider', provider: provider('a', { consent: true }) });
    const erased = reduce(data, { type: 'data/erase' });
    expect(erased.ai).toEqual(emptyData().ai);
  });
});
