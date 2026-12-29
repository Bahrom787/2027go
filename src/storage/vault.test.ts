import { describe, expect, it } from 'vitest';
import { hasPlainText, isSealed, marksLocked, openMarks, pairsFor, parseMarks, protectedOf, sealedTexts, swapTexts } from '../domain/vault';
import { dataWith } from '../domain/testkit';
import type { AppData } from '../domain/types';
import { reduce, restoreStep } from '../state/reducer';
import { createVault, isUnlocked, keyOf, lockIfIdle, lockVault, markActive, openText, rememberKey, sealText, VAULT_ITERATIONS } from './vault';
import { exportData, importData, sanitize } from './storage';

// A small number of rounds keeps the tests quick; the app itself always uses VAULT_ITERATIONS.
const FAST = 1000;

function withPrivate(): AppData {
  const data = dataWith([]);
  return {
    ...data,
    tools: { ...data.tools, diary: [{ id: 'd1', date: '2027-02-01', title: 'Трудный день', text: 'Личное', updatedAt: '2027-02-01' }], capsules: [{ id: 'c1', writtenAt: '2027-01-02', openOn: '2027-12-31', title: 'Себе', text: 'Письмо', openedAt: null }] },
    life: { ...data.life, journal: [{ id: 'j1', date: '2027-02-01', mood: 3, energy: 2, stress: 'экзамен', good: '', gratitude: 'маме', text: 'устал' }], notes: [{ id: 'n1', title: 'Заметка', text: 'тайна', updatedAt: '2027-02-01' }] },
  };
}

describe('password protection of private entries', () => {
  it('uses 600 000 rounds of PBKDF2 by default and never stores the password', async () => {
    expect(VAULT_ITERATIONS).toBe(600_000);
    const { vault } = await createVault('long password 1', 15, FAST);
    expect(JSON.stringify(vault)).not.toContain('long password 1');
    expect(vault.check.startsWith('enc1:')).toBe(true);
    expect(atob(vault.salt)).toHaveLength(16);
  });

  it('encrypts and opens a text; every encryption of the same text looks different', async () => {
    const { key } = await createVault('long password 1', 15, FAST);
    const a = await sealText(key, 'Привет, дневник');
    const b = await sealText(key, 'Привет, дневник');
    expect(a).not.toBe(b);
    expect(a).not.toContain('Привет');
    expect(await openText(key, a)).toBe('Привет, дневник');
    expect(await openText(key, 'plain')).toBe('plain');
    expect(await sealText(key, '')).toBe('');
  });

  it('keeps a long entry whole', async () => {
    const { key } = await createVault('long password 1', 15, FAST);
    const long = 'ж'.repeat(300_000);
    expect(await openText(key, await sealText(key, long))).toBe(long);
  });

  it('recognises the right password and refuses a wrong one', async () => {
    const { vault } = await createVault('long password 1', 15, FAST);
    expect(await keyOf(vault, 'long password 1')).not.toBeNull();
    expect(await keyOf(vault, 'long password 2')).toBeNull();
  });

  it('refuses a changed encrypted text instead of showing something else', async () => {
    const { key } = await createVault('long password 1', 15, FAST);
    const sealed = await sealText(key, 'текст');
    const bytes = Uint8Array.from(atob(sealed.slice(5)), (c) => c.charCodeAt(0));
    bytes[bytes.length - 1] = (bytes.at(-1) ?? 0) ^ 1;
    const changed = `enc1:${btoa(String.fromCharCode(...bytes))}`;
    await expect(openText(key, changed)).rejects.toThrow();
    const other = await createVault('another password', 15, FAST);
    await expect(openText(other.key, sealed)).rejects.toThrow();
  });

  it('encrypts exactly the private texts and the mood and energy marks, and leaves dates and titles readable', async () => {
    const data = withPrivate();
    const { vault, key } = await createVault('long password 1', 15, FAST);
    const pairs = await pairsFor(protectedOf(data), (text) => sealText(key, text), (text) => !isSealed(text));
    const next = reduce(data, { type: 'vault/apply', vault, pairs }, '2027-02-02');
    const d = next.tools.diary[0];
    const j = next.life.journal[0];
    expect(isSealed(d?.title ?? '') && isSealed(d?.text ?? '')).toBe(true);
    expect([j?.stress, j?.gratitude, j?.text].every((x) => isSealed(x ?? ''))).toBe(true);
    expect(j?.good).toBe('');
    // The marks are not left as numbers: both sit in one encrypted text.
    expect(j?.mood).toBeNull();
    expect(j?.energy).toBeNull();
    expect(isSealed(j?.marks ?? '')).toBe(true);
    expect(parseMarks(await openText(key, j!.marks!), 'j1')).toEqual({ mood: 3, energy: 2 });
    expect(next.tools.capsules[0]?.title).toBe('Себе');
    expect(isSealed(next.tools.capsules[0]?.text ?? '')).toBe(true);
    expect(next.life.notes[0]?.title).toBe('Заметка');
    expect(isSealed(next.life.notes[0]?.text ?? '')).toBe(true);
    expect(hasPlainText(protectedOf(next))).toBe(false);
    expect(sealedTexts(protectedOf(next))).toHaveLength(8);
    const raw = JSON.stringify(next);
    for (const word of ['Личное', 'Трудный день', 'экзамен', 'маме', 'устал', 'Письмо', 'тайна', '"mood":3', '"energy":2']) expect(raw).not.toContain(word);
    // What is stored on the device, in a backup file and in an import says the same.
    const stored = exportData(next, new Date('2027-02-02T00:00:00Z'));
    expect(stored).not.toContain('"mood":3');
    const back = importData(stored).life.journal[0]!;
    expect(back.mood).toBeNull();
    expect(back.marks).toBe(j?.marks);
  });

  it('shows the marks only while they are open, and gives two days with equal marks different ciphertexts', async () => {
    const base = withPrivate();
    const data: AppData = { ...base, life: { ...base.life, journal: [...base.life.journal, { id: 'j2', date: '2027-02-02', mood: 3, energy: 2, stress: '', good: '', gratitude: '', text: '' }] } };
    const { vault, key } = await createVault('long password 1', 15, FAST);
    const next = reduce(data, { type: 'vault/apply', vault, pairs: await pairsFor(protectedOf(data), (text) => sealText(key, text), (text) => !isSealed(text)) }, '2027-02-02');
    const [a, b] = next.life.journal;
    expect(a!.marks).not.toBe(b!.marks);
    // Locked: nothing is open, the marks read as missing and the screens are told they are locked.
    const locked = () => '';
    expect(openMarks(a!, locked)).toMatchObject({ mood: null, energy: null });
    expect(marksLocked(next.life.journal, locked)).toBe(true);
    // Unlocked: the opened text gives the numbers back.
    const open = new Map([[a!.marks!, await openText(key, a!.marks!)], [b!.marks!, await openText(key, b!.marks!)]]);
    const read = (text: string) => open.get(text) ?? '';
    expect(openMarks(a!, read)).toMatchObject({ mood: 3, energy: 2 });
    expect(openMarks(a!, read).marks).toBeUndefined();
    expect(marksLocked(next.life.journal, read)).toBe(false);
    // Marks moved onto another entry do not open there.
    expect(openMarks({ ...b!, marks: a!.marks }, read)).toMatchObject({ mood: null, energy: null });
  });

  it('marks that arrive as plain numbers under the protection are found and encrypted', async () => {
    const data = withPrivate();
    const { vault, key } = await createVault('long password 1', 15, FAST);
    const sealed = reduce(data, { type: 'vault/apply', vault, pairs: await pairsFor(protectedOf(data), (text) => sealText(key, text), (text) => !isSealed(text)) }, '2027-02-02');
    expect(hasPlainText(protectedOf(sealed))).toBe(false);
    const synced: AppData = { ...sealed, life: { ...sealed.life, journal: [...sealed.life.journal, { id: 'j9', date: '2027-02-03', mood: 1, energy: null, stress: '', good: '', gratitude: '', text: '' }] } };
    expect(hasPlainText(protectedOf(synced))).toBe(true);
    const again = reduce(synced, { type: 'vault/apply', vault, pairs: await pairsFor(protectedOf(synced), (text) => sealText(key, text), (text) => !isSealed(text)) }, '2027-02-03');
    const j9 = again.life.journal.find((j) => j.id === 'j9')!;
    expect(j9.mood).toBeNull();
    expect(parseMarks(await openText(key, j9.marks!), 'j9')).toEqual({ mood: 1, energy: null });
  });

  it('drops anything but an encrypted text in place of the marks when data is read', () => {
    const data = withPrivate();
    const raw = JSON.parse(JSON.stringify(data)) as AppData;
    raw.life.journal[0] = { ...raw.life.journal[0]!, marks: 'm1|j1|5|5' };
    const read = sanitize(raw).life.journal[0]!;
    expect(read.marks).toBeUndefined();
    expect(read.mood).toBe(3);
    raw.life.journal[0] = { ...raw.life.journal[0]!, marks: 'enc1:AAAA' };
    const sealed = sanitize(raw).life.journal[0]!;
    expect(sealed.marks).toBe('enc1:AAAA');
    expect(sealed.mood).toBeNull();
  });

  it('never overwrites an entry written while the texts were being encrypted', async () => {
    const data = withPrivate();
    const { vault, key } = await createVault('long password 1', 15, FAST);
    const pairs = await pairsFor(protectedOf(data), (text) => sealText(key, text), (text) => !isSealed(text));
    // Meanwhile the note was edited and a new diary entry came from another device.
    const edited: AppData = {
      ...data,
      life: { ...data.life, notes: [{ id: 'n1', title: 'Заметка', text: 'новый текст', updatedAt: '2027-02-02' }] },
      tools: { ...data.tools, diary: [...data.tools.diary, { id: 'd2', date: '2027-02-02', title: '', text: 'с телефона', updatedAt: '2027-02-02' }] },
    };
    const next = reduce(edited, { type: 'vault/apply', vault, pairs }, '2027-02-02');
    expect(next.life.notes[0]?.text).toBe('новый текст');
    expect(next.tools.diary.map((d) => d.id)).toEqual(['d1', 'd2']);
    expect(next.tools.diary[1]?.text).toBe('с телефона');
    expect(hasPlainText(protectedOf(next))).toBe(true);
  });

  it('changes the password and removes the protection without losing a word', async () => {
    const data = withPrivate();
    const first = await createVault('long password 1', 15, FAST);
    const sealed = reduce(data, { type: 'vault/apply', vault: first.vault, pairs: await pairsFor(protectedOf(data), (t) => sealText(first.key, t)) }, '2027-02-02');
    const second = await createVault('long password 2', 15, FAST);
    const resealed = reduce(sealed, { type: 'vault/apply', vault: second.vault, pairs: await pairsFor(protectedOf(sealed), async (t) => sealText(second.key, await openText(first.key, t))) }, '2027-02-02');
    await expect(pairsFor(protectedOf(resealed), (t) => openText(first.key, t), isSealed)).rejects.toThrow();
    const open = reduce(resealed, { type: 'vault/apply', vault: null, pairs: await pairsFor(protectedOf(resealed), (t) => openText(second.key, t), isSealed) }, '2027-02-02');
    expect(open.vault).toBeNull();
    expect(protectedOf(open)).toEqual(protectedOf(data));
  });

  it('keeps the protection through a full backup and through the check of stored data', async () => {
    const data = withPrivate();
    const { vault, key } = await createVault('long password 1', 5, FAST);
    const sealed = reduce(data, { type: 'vault/apply', vault, pairs: await pairsFor(protectedOf(data), (t) => sealText(key, t)) }, '2027-02-02');
    const back = importData(exportData(sealed));
    expect(back.vault).toEqual(vault);
    expect(protectedOf(back)).toEqual(protectedOf(sealed));
    expect(await openText(key, back.tools.diary[0]?.text ?? '')).toBe('Личное');
    expect(sanitize({ ...sealed, vault: { ...vault, iterations: 5 } }).vault).toBeNull();
    expect(sanitize({ ...sealed, vault: { ...vault, check: 'plain' } }).vault).toBeNull();
    expect(sanitize({ ...sealed, vault: { ...vault, lockMinutes: 7 } }).vault?.lockMinutes).toBe(15);
  });

  it('locks after the chosen idle time and forgets the key', async () => {
    const { vault, key } = await createVault('long password 1', 1, FAST);
    rememberKey(vault, key);
    markActive();
    expect(isUnlocked(vault)).toBe(true);
    lockIfIdle(vault, Date.now() + 30_000);
    expect(isUnlocked(vault)).toBe(true);
    lockIfIdle(vault, Date.now() + 61_000);
    expect(isUnlocked(vault)).toBe(false);
    rememberKey(vault, key);
    lockVault();
    expect(isUnlocked(vault)).toBe(false);
    expect(isUnlocked(null)).toBe(false);
  });
});

describe('undo and redo', () => {
  it('put back the records but keep conversations and reading positions as they are now', () => {
    const base = dataWith([]);
    const before: AppData = { ...base, kb: { ...base.kb, materials: [{ ...({} as AppData['kb']['materials'][number]), id: 'm', title: 'Книга', position: 3, parts: 100, openedAt: '2027-01-01', state: 'reading' } as AppData['kb']['materials'][number]] } };
    const now: AppData = {
      ...before,
      tasks: [],
      settings: { ...before.settings, density: 'compact' },
      ai: { ...before.ai, chats: [{ id: 'chat', title: 'Вопрос', createdAt: '2027-01-02', messages: [] } as unknown as AppData['ai']['chats'][number]] },
      kb: { ...before.kb, materials: before.kb.materials.map((m) => ({ ...m, position: 40, openedAt: '2027-01-05' })) },
    };
    const back = restoreStep(now, before);
    expect(back.settings.density).toBe(before.settings.density);
    expect(back.ai.chats).toEqual(now.ai.chats);
    expect(back.kb.materials[0]?.position).toBe(40);
    expect(back.kb.materials[0]?.openedAt).toBe('2027-01-05');
  });
});

describe('swapTexts', () => {
  it('leaves everything as it is with no pairs', () => {
    const texts = protectedOf(withPrivate());
    expect(swapTexts(texts, [])).toBe(texts);
  });
  it('treats texts like __proto__ as ordinary words', () => {
    const data = withPrivate();
    const texts = { ...protectedOf(data), notes: [{ id: 'n', title: 'x', text: '__proto__', updatedAt: '2027-01-01' }] };
    expect(swapTexts(texts, [['__proto__', 'enc1:x']]).notes[0]?.text).toBe('enc1:x');
  });
});

describe('protection and sync', () => {
  it('carries the protection and the encrypted texts to another device, where the same password opens them', async () => {
    const { mergeData } = await import('../domain/merge');
    const base = withPrivate();
    const { vault, key } = await createVault('long password 1', 15, FAST);
    // Device A turns protection on; device B, not yet synced, writes a new diary entry in plain text.
    const a = reduce(base, { type: 'vault/apply', vault, pairs: await pairsFor(protectedOf(base), (t) => sealText(key, t)) }, '2027-02-02');
    const b: AppData = { ...base, tools: { ...base.tools, diary: [...base.tools.diary, { id: 'd2', date: '2027-02-02', title: '', text: 'с телефона', updatedAt: '2027-02-02' }] } };
    const merged = mergeData(base, b, a).data;
    expect(mergeData(base, b, a).conflicts).toEqual([]);
    expect(merged.vault).toEqual(vault);
    expect(merged.tools.diary.map((d) => d.id)).toEqual(['d1', 'd2']);
    // On B the same password opens what A encrypted, and the keeper encrypts B's own new entry.
    const keyOnB = await keyOf(merged.vault as NonNullable<AppData['vault']>, 'long password 1');
    expect(keyOnB).not.toBeNull();
    expect(await openText(keyOnB as CryptoKey, merged.tools.diary[0]?.text ?? '')).toBe('Личное');
    expect(hasPlainText(protectedOf(merged))).toBe(true);
    const sealedOnB = reduce(merged, { type: 'vault/apply', vault: merged.vault, pairs: await pairsFor(protectedOf(merged), (t) => sealText(keyOnB as CryptoKey, t), (t) => !isSealed(t)) }, '2027-02-02');
    expect(hasPlainText(protectedOf(sealedOnB))).toBe(false);
    expect(await openText(key, sealedOnB.tools.diary[1]?.text ?? '')).toBe('с телефона');
    // A, which last synced its own state, takes B's encrypted entry without asking anything.
    const back = mergeData(a, a, sealedOnB);
    expect(back.conflicts).toEqual([]);
    expect(back.data.tools.diary).toHaveLength(2);
  });
});

describe('encrypted texts outside the protected screens', () => {
  it('are never found by search or given to the assistant, even where the diary may be searched', async () => {
    const { searchAll } = await import('../domain/search');
    const { buildContext } = await import('../domain/ai');
    const data = withPrivate();
    const { vault, key } = await createVault('long password 1', 15, FAST);
    const sealed = reduce(data, { type: 'vault/apply', vault, pairs: await pairsFor(protectedOf(data), (t) => sealText(key, t)) }, '2027-02-02');
    for (const word of ['Личное', 'экзамен', 'Письмо', 'тайна', 'enc1']) {
      expect(searchAll(sealed, word, { diary: true, today: '2027-02-02' } as Parameters<typeof searchAll>[2])).toEqual([]);
    }
    const context = JSON.stringify(buildContext(sealed, ['wellbeing', 'notes', 'reviews'], '2027-02-02'));
    for (const word of ['Личное', 'экзамен', 'маме', 'устал', 'тайна', 'enc1:']) expect(context).not.toContain(word);
  });
});
