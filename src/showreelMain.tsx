import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import ErrorBoundary from './ErrorBoundary.tsx';
import ShowreelApp from './ShowreelApp.tsx';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <ShowreelApp />
    </ErrorBoundary>
  </React.StrictMode>,
);
