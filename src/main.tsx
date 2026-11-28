import { createRoot } from 'react-dom/client';
import App from './App';
import {TvView} from './TvView';
import './styles.css';
import './player-layout.css';
import './tv.css';
const match=location.pathname.match(/^\/tv\/([A-Za-z0-9_-]{43})\/?$/);
createRoot(document.getElementById('root')!).render(match?<TvView token={match[1]}/>:<App/>);
if ('serviceWorker' in navigator && import.meta.env.PROD) void navigator.serviceWorker.register('/sw.js');
