import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { watchDatabase } from './dbstatus';
import { initAutoSync } from './sync';
import { initTheme } from './theme';
import './styles.css';

const root = document.getElementById('root');
if (!root) throw new Error('No #root element in index.html');

initTheme();
watchDatabase();
void initAutoSync();

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
