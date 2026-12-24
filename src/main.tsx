import '@git-diff-view/react/styles/diff-view-pure.css';
import '@fontsource-variable/instrument-sans/wght.css';
import './styles.css';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';

import { loadState } from './state.ts';

const root = document.getElementById('root')!;
// Drafts must be loaded first; starting without them would let the next save overwrite them.
loadState().then(
  () => createRoot(root).render(<App />),
  (e) => { root.textContent = `Could not load your saved drafts from the local server: ${e.message}. Is it running? Reload to retry.`; },
);
