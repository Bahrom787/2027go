import '@fontsource-variable/onest/wght.css';
import '@fontsource-variable/unbounded/wght.css';
import './styles.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { startPwa } from './pwa/pwa';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// The app is kept on the device for work without a network only in the built version: the development server changes its files all the time.
if (import.meta.env.PROD) void startPwa();
