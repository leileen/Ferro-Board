import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';

import './design-system/tokens/base.css';
import './design-system/tokens/m3-expressive.css';
import './design-system/tokens/liquid-glass.css';

import { ErrorBoundary } from './components/ErrorBoundary';

declare global {
  interface Window {
    __FERRO_WINDOW__?: string;
  }
}

const isQuickCapture =
  typeof window !== 'undefined' &&
  (window.__FERRO_WINDOW__ === 'quick-capture' ||
    window.location.search.includes('window=quick-capture'));

const isWidget =
  typeof window !== 'undefined' &&
  (window.__FERRO_WINDOW__ === 'widget' ||
    window.location.search.includes('mode=widget'));

const isCompanion =
  typeof window !== 'undefined' &&
  (window.__FERRO_WINDOW__ === 'companion' ||
    window.location.search.includes('mode=companion'));

const isDropShelf =
  typeof window !== 'undefined' &&
  (window.__FERRO_WINDOW__ === 'drop-shelf' ||
    window.location.search.includes('mode=drop-shelf'));

const App = lazy(() => import('./App'));
const QuickCaptureApp = lazy(
  () => import('./features/quick-capture/QuickCaptureApp'),
);
const WidgetApp = lazy(() => import('./widget/WidgetApp'));
const CompanionApp = lazy(() => import('./companion/CompanionApp'));
const DropShelfApp = lazy(() => import('./drop-shelf/DropShelfApp'));

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <Suspense fallback={null}>
        {isDropShelf ? (
          <DropShelfApp />
        ) : isCompanion ? (
          <CompanionApp />
        ) : isWidget ? (
          <WidgetApp />
        ) : isQuickCapture ? (
          <QuickCaptureApp />
        ) : (
          <App />
        )}
      </Suspense>
    </ErrorBoundary>
  </StrictMode>,
);
