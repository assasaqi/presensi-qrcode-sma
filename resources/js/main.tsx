import { RouterProvider } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@material/web/ripple/ripple.js';
import '@material/web/divider/divider.js';
import './styles/tokens.css';
import './styles/app.css';
import { router } from './router';
import { initHorizontalActionSwipe } from './services/swipeScroll';

initHorizontalActionSwipe();

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {
      // Abaikan jika browser menolak registrasi SW pada origin/mode saat ini.
    });
  });
}

const rootElement = document.getElementById('app');
if (!rootElement) {
  throw new Error('Root element #app tidak ditemukan.');
}

createRoot(rootElement).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
