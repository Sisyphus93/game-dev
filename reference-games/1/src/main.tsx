import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';

// StrictMode's double mount would build the whole set twice, so it is left off.
createRoot(document.getElementById('root')!).render(<App />);
