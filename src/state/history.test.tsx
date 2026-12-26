import { act, render, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { pairsFor, protectedOf } from '../domain/vault';
import { createVault, sealText } from '../storage/vault';
import { StoreProvider, useStore } from './store';

type Api = ReturnType<typeof useStore>;
let api: Api | null = null;
function Probe() {
  api = useStore();
  return null;
}

describe('undo history and the password protection', () => {
  it('forgets every earlier state once the protection encrypts the texts, so undo cannot bring plain text back', async () => {
    api = null;
    render(<StoreProvider><Probe /></StoreProvider>);
    await waitFor(() => expect(api).not.toBeNull());
    act(() => api!.dispatch({ type: 'tools/save', list: 'diary', item: { id: 'd1', date: '2027-01-04', title: 'Тайна', text: 'Очень личное', updatedAt: '2027-01-04' } }));
    await waitFor(() => expect(api!.canUndo).toBe(true));
    const { vault, key } = await createVault('пароль защиты 2027', 15, 1000);
    const pairs = await pairsFor(protectedOf(api!.data), (text) => sealText(key, text));
    act(() => api!.dispatch({ type: 'vault/apply', vault, pairs }));
    await waitFor(() => expect(api!.data.vault).not.toBeNull());
    expect(api!.canUndo).toBe(false);
    let undone = true;
    act(() => {
      undone = api!.undo();
    });
    expect(undone).toBe(false);
    expect(JSON.stringify(api!.data)).not.toContain('Очень личное');
  });
});
