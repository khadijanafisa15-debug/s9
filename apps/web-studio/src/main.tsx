import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { decodeProject } from './lib/share';
import './styles.css';

const shared = decodeProject(location.hash);
if (shared) history.replaceState(null, '', location.pathname + location.search);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App initialProject={shared} />
  </StrictMode>,
);
