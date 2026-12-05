import type { ProjectFiles } from './types';

/** The project every new S9 session starts from. */
export const STARTER_FILES: ProjectFiles = {
  'src/main.tsx': `import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
`,
  'src/App.tsx': `import { useState } from 'react';

export default function App() {
  const [count, setCount] = useState(0);
  return (
    <main className="min-h-screen bg-gradient-to-br from-slate-950 via-violet-950 to-slate-900 text-white flex items-center justify-center p-8">
      <div className="max-w-xl text-center space-y-6">
        <p className="inline-block rounded-full border border-white/15 px-3 py-1 text-xs tracking-widest uppercase text-violet-200">S9 starter</p>
        <h1 className="text-5xl font-bold tracking-tight">Describe an app. Watch it appear.</h1>
        <p className="text-slate-300">Type a prompt in the studio. S9 writes the code, type-checks and builds it in your browser, then updates this preview.</p>
        <button
          className="rounded-xl bg-violet-500 px-5 py-2.5 font-semibold shadow-lg shadow-violet-500/30 hover:bg-violet-400 transition"
          onClick={() => setCount((c) => c + 1)}
        >
          Clicked {count} {count === 1 ? 'time' : 'times'}
        </button>
      </div>
    </main>
  );
}
`,
  'src/index.css': `@tailwind base;
@tailwind components;
@tailwind utilities;

body {
  font-family: Inter, ui-sans-serif, system-ui, sans-serif;
}
`,
};
