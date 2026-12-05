import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { PageErrorBoundary } from './components/ui/PageErrorBoundary';
import { initTelegramMiniAppUi } from './lib/telegram';
import './index.css';

initTelegramMiniAppUi();

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <PageErrorBoundary>
      <App />
    </PageErrorBoundary>
  </React.StrictMode>
);
