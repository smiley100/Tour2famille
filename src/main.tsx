import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/nunito/latin-400.css';
import '@fontsource/nunito/latin-600.css';
import '@fontsource/nunito/latin-700.css';
import '@fontsource/nunito/latin-800.css';
import '@fontsource/nunito/latin-900.css';
import './styles.css';
import { App } from './App';
import { registerSW } from 'virtual:pwa-register';
import { Secours, surveillerErreurs } from './components/Secours';

registerSW({ immediate: true });
surveillerErreurs();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Secours>
      <App />
    </Secours>
  </StrictMode>,
);
