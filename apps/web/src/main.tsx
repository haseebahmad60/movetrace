import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { initAutoSync } from './sync';
import { initTheme } from './theme';
import './styles.css';

const root = document.getElementById('root');
if (!root) throw new Error('No #root element in index.html');

initTheme();
void initAutoSync();

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
