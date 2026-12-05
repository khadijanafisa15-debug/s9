import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import App from '../src/App';
import { sampleReport } from '../src/sample';

const editor = () => screen.getByRole('textbox', { name: /^Contents of/ }) as HTMLTextAreaElement;

describe('editor shell', () => {
  it('renders the three panels with the first file open', () => {
    render(<App />);
    expect(screen.getByRole('navigation', { name: 'File explorer' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Code editor' })).toBeInTheDocument();
    expect(screen.getByRole('complementary', { name: 'AI panel' })).toBeInTheDocument();
    expect(editor()).toHaveAccessibleName('Contents of README.md');
  });

  it('opens files from the tree and collapses folders', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'index.ts' }));
    expect(editor().value).toContain("import { add } from './math'");

    const server = screen.getByRole('button', { name: /server/ });
    expect(server).toHaveAttribute('aria-expanded', 'true');
    await user.click(server);
    expect(server).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('button', { name: 'app.py' })).not.toBeInTheDocument();
  });

  it('edits, marks dirty and saves with Ctrl+S', async () => {
    const user = userEvent.setup();
    render(<App files={{ 'a.ts': 'const a = 1;\n' }} proposals={[]} report={null} />);
    await user.type(editor(), '// hi');
    expect(screen.getAllByLabelText('unsaved changes').length).toBeGreaterThan(0);
    expect(screen.getByText(/1 unsaved/)).toBeInTheDocument();
    fireEvent.keyDown(editor(), { key: 's', ctrlKey: true });
    expect(screen.queryByLabelText('unsaved changes')).not.toBeInTheDocument();
    expect(editor().value).toBe('const a = 1;\n// hi');
  });

  it('inserts spaces on Tab', () => {
    render(<App files={{ 'a.ts': 'x' }} proposals={[]} report={null} />);
    const ta = editor();
    ta.setSelectionRange(0, 0);
    fireEvent.keyDown(ta, { key: 'Tab' });
    expect(editor().value).toBe('  x');
  });

  it('shows AI diffs and applies them to the workspace', async () => {
    const user = userEvent.setup();
    render(<App />);
    const proposal = screen.getByRole('article', { name: 'Add clamp() helper with tests' });
    expect(within(proposal).getByText('Pending review')).toBeInTheDocument();
    const diff = within(proposal).getByRole('table', { name: 'Diff of src/math.ts' });
    expect(within(diff).getByText(/export function clamp/)).toBeInTheDocument();
    expect(screen.getAllByTitle('Pending AI edit')).toHaveLength(1); // math.test.ts not in tree yet

    await user.click(within(proposal).getByRole('button', { name: 'Apply' }));
    expect(within(proposal).getByText('Applied')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'math.test.ts' }));
    expect(editor().value).toContain('clamps into range');
  });

  it('flags conflicts instead of overwriting local edits', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByTitle('src/math.ts'));
    await user.type(editor(), '// local');
    await user.click(screen.getByRole('button', { name: 'Apply' }));
    expect(screen.getByRole('alert')).toHaveTextContent('src/math.ts');
    expect(editor().value).toContain('// local');
  });

  it('rejects AI diffs', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'Reject' }));
    expect(screen.getByText('Rejected')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Apply' })).not.toBeInTheDocument();
  });

  it('shows verification results with stack traces and jumps to files', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('tab', { name: /Verification/ }));
    expect(screen.getByTestId('overall-status')).toHaveTextContent('Verification failed');
    expect(screen.getByText('2 passed · 2 failed · 3.42s')).toBeInTheDocument();
    expect(screen.getByText('server.tests.test_app::test_health')).toBeInTheDocument();
    expect(screen.getByText(/Differing items/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'server/tests/test_app.py:5' }));
    expect(editor()).toHaveAccessibleName('Contents of server/tests/test_app.py');

    const ruff = screen.getByRole('button', { name: /ruff/ });
    expect(ruff).toHaveAttribute('aria-expanded', 'false');
    await user.click(ruff);
    expect(screen.getAllByText('No issues.')).toHaveLength(1);
  });

  it('imports a verification report file', async () => {
    const user = userEvent.setup();
    render(<App proposals={[]} report={null} />);
    await user.click(screen.getByRole('tab', { name: /Verification/ }));
    expect(screen.getByText('No verification run yet')).toBeInTheDocument();

    const passing = { ...sampleReport, ok: true, status: 'passed', results: [sampleReport.results[0]] };
    const input = screen.getByLabelText('Verification report file');
    await user.upload(input, new File([JSON.stringify(passing)], 'report.json', { type: 'application/json' }));
    expect(await screen.findByText('All checks passed')).toBeInTheDocument();

    await user.upload(input, new File(['nope'], 'bad.json', { type: 'application/json' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('not valid JSON');
  });
});
