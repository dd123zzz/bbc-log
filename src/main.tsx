import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { AuthProvider } from './auth/AuthProvider.tsx';
import AuthGate from './auth/AuthGate.tsx';
import { RepoProvider } from './data/RepoProvider.tsx';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthProvider>
      <AuthGate>
        <RepoProvider>
          <App />
        </RepoProvider>
      </AuthGate>
    </AuthProvider>
  </StrictMode>,
);
