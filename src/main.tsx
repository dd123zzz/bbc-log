import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/tokens.css';
import './styles/base.css';
import App from './App.tsx';
import { AuthProvider } from './auth/AuthProvider.tsx';
import AuthGate from './auth/AuthGate.tsx';
import { RepoProvider } from './data/RepoProvider.tsx';
import { ThemeSync } from './components/ThemeSync.tsx';
import { WriteErrorBanner } from './components/WriteErrorBanner.tsx';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthProvider>
      <AuthGate>
        <RepoProvider>
          <ThemeSync />
          <WriteErrorBanner />
          <App />
        </RepoProvider>
      </AuthGate>
    </AuthProvider>
  </StrictMode>,
);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  void navigator.serviceWorker
    .register(`${import.meta.env.BASE_URL}sw.js`)
    .catch((error: unknown) => {
      console.warn('Could not prepare BBC Log for offline use.', error);
    });
}
