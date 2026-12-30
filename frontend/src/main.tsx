import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import './design-system/tokens/base.css';
import './design-system/tokens/m3-expressive.css';
import './design-system/tokens/liquid-glass.css';

import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
