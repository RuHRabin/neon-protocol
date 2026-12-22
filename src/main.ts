/**
 * NEON PROTOCOL — entry point.
 */
import '@fontsource/chakra-petch/latin-500.css';
import '@fontsource/chakra-petch/latin-600.css';
import '@fontsource/chakra-petch/latin-700.css';
import '@fontsource/jetbrains-mono/latin-400.css';
import '@fontsource/jetbrains-mono/latin-500.css';
import './ui/styles/tokens.css';
import './ui/styles/base.css';
import './ui/styles/boot.css';
import './ui/styles/frame.css';
import './ui/styles/terminal.css';
import './ui/styles/hud.css';
import './ui/styles/mission.css';
import './ui/styles/screens.css';
import { App } from './app/app';

const host = document.getElementById('app');
if (!host) throw new Error('#app element missing from index.html');

window.addEventListener('error', (e) => window.__NEON__?.errors.push(String(e.message)));
window.addEventListener('unhandledrejection', (e) => window.__NEON__?.errors.push(String(e.reason)));

void new App(host).start();
