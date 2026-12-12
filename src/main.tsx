import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { ClientCardPage } from './components/ClientCardPage';
import './index.css';

const cardRouteMatch = window.location.pathname.match(
  /^\/card\/([A-Za-z0-9_-]{20,64})\/?$/
);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {cardRouteMatch ? <ClientCardPage token={cardRouteMatch[1]} /> : <App />}
  </StrictMode>
);
