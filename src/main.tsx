import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles.css';
import { initBaniantree } from './ui/baniantree';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

initBaniantree();

if ('serviceWorker' in navigator && import.meta.env.PROD && location.protocol === 'https:') {
  addEventListener('load', () => void navigator.serviceWorker.register('/sw.js'));
}
