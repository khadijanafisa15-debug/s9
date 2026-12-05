import type { ChatMessage, ChatOptions, LLMProvider } from '@s9/self-healing-agent';
import type { ProjectFiles } from '@s9/wasm-sandbox';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import type { StudioDeps } from '../src/lib/deps';
import { PolarLicenseClient } from '../src/lib/license';
import type { StudioVerification } from '../src/lib/sandbox';
import { memoryStore } from '../src/lib/storage';

const BROKEN = `<s9-file path="src/App.tsx">export default function App() { return <h1>{missing}</h1>; }</s9-file>`;
const FIXED = `Here is your todo app.\n<s9-file path="src/App.tsx">export default function App() { return <h1 className="p-4">Todos</h1>; }</s9-file>`;

function scriptedProvider(replies: string[]) {
  const calls: ChatMessage[][] = [];
  const provider: LLMProvider = {
    id: 'ollama',
    model: 'test',
    async chat(messages: ChatMessage[], options?: ChatOptions) {
      calls.push(messages.map((m) => ({ ...m })));
      const reply = replies.shift() ?? '';
      options?.onToken?.(reply);
      return reply;
    },
  };
  return { provider, calls };
}

function fakeVerifier() {
  const verify = vi.fn(async (files: ProjectFiles): Promise<StudioVerification> => {
    const app = files['src/App.tsx'] ?? '';
    if (app.includes('missing')) return { ok: false, diagnostics: [{ source: 'typescript', file: 'src/App.tsx', line: 1, column: 40, code: 'TS2304', message: "Cannot find name 'missing'." }], durationMs: 3 };
    return { ok: true, diagnostics: [], html: `<html><body>${app.length}</body></html>`, durationMs: 7 };
  });
  return { verify };
}

function setup(replies: string[], licenseClient?: PolarLicenseClient) {
  const { provider, calls } = scriptedProvider(replies);
  const verifier = fakeVerifier();
  const deps: StudioDeps = {
    createProvider: () => provider,
    createVerifier: () => verifier,
    license: licenseClient ?? new PolarLicenseClient({ organizationId: '', store: memoryStore() }),
  };
  const buildStandalone = vi.fn(async () => '<html></html>');
  render(<App deps={deps} buildStandalone={buildStandalone} />);
  return { calls, verifier, buildStandalone, user: userEvent.setup() };
}

describe('S9 Studio', () => {
  it('renders the split-pane studio and boots the starter preview', async () => {
    const { verifier } = setup([]);
    expect(screen.getByRole('region', { name: 'Prompt builder' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Code inspector' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Built with S9/ })).toBeInTheDocument();
    const frame = await screen.findByTitle('App preview');
    expect(frame).toHaveAttribute('sandbox', expect.stringContaining('allow-scripts'));
    expect(verifier.verify).toHaveBeenCalledWith(expect.objectContaining({ 'src/App.tsx': expect.any(String) }));
    expect(screen.getByRole('button', { name: /src\/App\.tsx/ })).toBeInTheDocument();
  });

  it('self-heals compiler errors before updating the preview', async () => {
    const { calls, verifier, user } = setup([BROKEN, FIXED]);
    const frame = await screen.findByTitle('App preview');
    const initialDoc = frame.getAttribute('srcdoc');

    await user.type(screen.getByRole('textbox', { name: 'Prompt' }), 'Build a todo app{Enter}');
    expect(await screen.findByText('Here is your todo app.')).toBeInTheDocument();
    expect(screen.getByText('Self-healed in 2 attempts')).toBeInTheDocument();

    expect(calls).toHaveLength(2);
    expect(calls[1]!.at(-1)!.content).toContain("Cannot find name 'missing'");
    expect(verifier.verify).toHaveBeenCalledTimes(3); // boot + broken + fixed
    await waitFor(() => expect(screen.getByTitle('App preview').getAttribute('srcdoc')).not.toBe(initialDoc));

    await user.click(screen.getByRole('tab', { name: /Diff/ }));
    const diff = screen.getByRole('table', { name: 'Diff of src/App.tsx' });
    expect(within(diff).getByText(/Todos/)).toBeInTheDocument();
  });

  it('leaves the preview untouched when the build never verifies', async () => {
    setup([BROKEN, BROKEN, BROKEN]);
    const frame = await screen.findByTitle('App preview');
    const doc = frame.getAttribute('srcdoc');
    await userEvent.type(screen.getByRole('textbox', { name: 'Prompt' }), 'break it{Enter}');
    expect(await screen.findByText(/couldn't get a clean build after 3 attempts/)).toBeInTheDocument();
    expect(screen.getByText('1 remaining error(s)')).toBeInTheDocument();
    expect(screen.getByTitle('App preview').getAttribute('srcdoc')).toBe(doc);
  });

  it('auto-fixes runtime errors reported by the preview iframe', async () => {
    const { calls, user } = setup([FIXED]);
    const frame = (await screen.findByTitle('App preview')) as HTMLIFrameElement;
    act(() => {
      window.dispatchEvent(new MessageEvent('message', { data: { source: 's9-preview', type: 'error', message: 'x is not a function' }, source: frame.contentWindow }));
    });
    expect(await screen.findByRole('alert')).toHaveTextContent('x is not a function');
    await user.click(screen.getByRole('button', { name: 'Auto-fix' }));
    await screen.findByText('Here is your todo app.');
    expect(calls[0]!.at(-1)!.content).toContain('x is not a function');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('gates Pro exports behind a Polar license', async () => {
    const { user, buildStandalone } = setup([]);
    await screen.findByTitle('App preview');
    await user.click(screen.getByRole('button', { name: /Built with S9/ }));
    const dialog = screen.getByRole('dialog', { name: 'Share & export' });
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    await user.click(within(dialog).getByRole('button', { name: 'Single-file HTML' }));
    expect(buildStandalone).toHaveBeenCalledWith(expect.any(Object), 'My S9 App', true);

    await user.click(within(dialog).getByRole('button', { name: 'Push' }));
    expect(screen.getByRole('dialog', { name: 'S9 Pro' })).toBeInTheDocument();
    expect(screen.getByText(/Push to GitHub/, { selector: 'li' })).toBeInTheDocument();
  });

  it('unlocks white-label exports with an active license', async () => {
    const store = memoryStore();
    const fetch = vi.fn(async (url: string | URL | Request) =>
      String(url).endsWith('/activate') ? new Response(JSON.stringify({ id: 'act' })) : new Response(JSON.stringify({ status: 'granted', expires_at: null })),
    );
    const client = new PolarLicenseClient({ organizationId: 'org', store, fetch: fetch as unknown as typeof globalThis.fetch });
    const { user, buildStandalone } = setup([], client);
    await user.click(screen.getByRole('button', { name: 'Upgrade to Pro' }));
    await user.type(screen.getByRole('textbox', { name: 'Polar license key' }), 'S9-PRO-KEY-1234');
    await user.click(screen.getByRole('button', { name: 'Activate' }));
    expect(await screen.findByText(/is active/)).toBeInTheDocument();
    await user.keyboard('{Escape}');

    await user.click(screen.getByRole('button', { name: /Built with S9/ }));
    await user.click(screen.getByRole('checkbox', { name: /Remove “Built with S9” badge/ }));
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    await user.click(screen.getByRole('button', { name: 'Single-file HTML' }));
    expect(buildStandalone).toHaveBeenLastCalledWith(expect.any(Object), 'My S9 App', false);
  });

  it('asks for an API key before sending with a BYOK provider', async () => {
    localStorage.setItem('s9.settings.v1', JSON.stringify({ provider: 'openai' }));
    const { user, calls } = setup([]);
    await user.type(screen.getByRole('textbox', { name: 'Prompt' }), 'hello{Enter}');
    expect(screen.getByRole('dialog', { name: 'Model & runtime' })).toBeInTheDocument();
    expect(calls).toHaveLength(0);
    expect(screen.getByLabelText('OpenAI API key')).toHaveAttribute('type', 'password');
  });
});
