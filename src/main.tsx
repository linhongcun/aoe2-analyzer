import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './shared/styles/tokens.css';
import './shared/styles/base.css';
import './shared/styles/primitives.css';
import './shared/styles/picker-base.css';
import './shared/styles/forms.css';
import { installPreloadErrorRecovery } from './shared/utils/chunkRecoveryBrowser';
import './shared/styles/layout.css';
import './shared/styles/editorial.css';
import './shared/styles/cmdk.css';
import './shared/styles/bonus-condition.css';
import './shared/styles/pair-training.css';
import App from './app/App';

installPreloadErrorRecovery();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
