import '@fontsource-variable/inter';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './i18n';
import './index.css';

const root = document.getElementById('root');
if (!root) throw new Error('Elemento #root non trovato');
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
