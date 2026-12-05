import { describe, expect, it } from 'vitest';
import { diffFile, diffProjects } from '../src/lib/diff';
import { DEFAULT_SETTINGS, loadSettings, providerReady, saveSettings, toProviderConfig } from '../src/lib/settings';
import { memoryStore } from '../src/lib/storage';

describe('diff', () => {
  it('summarises added, modified and deleted files', () => {
    const changes = diffProjects({ 'a.ts': '1\n2\n3\n', 'b.ts': 'x\n', 'same.ts': 's' }, { 'a.ts': '1\nTWO\n3\n4\n', 'c.ts': 'n\nm\n', 'same.ts': 's' });
    expect(changes).toEqual([
      { path: 'a.ts', kind: 'modified', additions: 2, deletions: 1 },
      { path: 'b.ts', kind: 'deleted', additions: 0, deletions: 1 },
      { path: 'c.ts', kind: 'added', additions: 2, deletions: 0 },
    ]);
  });

  it('produces numbered lines and collapses unchanged regions', () => {
    const before = Array.from({ length: 20 }, (_, i) => `line ${i + 1}`).join('\n') + '\n';
    const after = before.replace('line 10\n', 'line ten\n');
    const lines = diffFile(before, after, 2);
    expect(lines[0]).toEqual({ type: 'gap', hidden: 7 });
    expect(lines).toContainEqual({ type: 'del', text: 'line 10', oldNo: 10 });
    expect(lines).toContainEqual({ type: 'add', text: 'line ten', newNo: 10 });
    expect(lines.at(-1)).toEqual({ type: 'gap', hidden: 8 });
  });
});

describe('settings', () => {
  it('defaults to local Ollama and persists BYOK settings', () => {
    const store = memoryStore();
    expect(loadSettings(store)).toEqual(DEFAULT_SETTINGS);
    expect(providerReady(DEFAULT_SETTINGS)).toBe(true);
    expect(toProviderConfig(DEFAULT_SETTINGS)).toMatchObject({ provider: 'ollama', baseUrl: 'http://localhost:11434' });

    const next = { ...DEFAULT_SETTINGS, provider: 'anthropic' as const, apiKeys: { anthropic: 'sk-ant' } };
    saveSettings(next, store);
    const loaded = loadSettings(store);
    expect(providerReady(loaded)).toBe(true);
    expect(toProviderConfig(loaded)).toEqual({ provider: 'anthropic', model: DEFAULT_SETTINGS.models.anthropic, apiKey: 'sk-ant', baseUrl: undefined });
    expect(providerReady({ ...loaded, provider: 'openai' })).toBe(false);
  });

  it('recovers from corrupt storage', () => {
    const store = memoryStore();
    store.setItem('s9.settings.v1', '{nope');
    expect(loadSettings(store)).toEqual(DEFAULT_SETTINGS);
  });
});
