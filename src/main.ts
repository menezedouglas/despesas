import { createApp } from 'vue';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter/latin-700.css';
import './styles.css';
import App from './App.vue';

async function start() {
  const api = window.despesas ?? await (await import('./browser')).createBrowserApi();
  createApp(App, { api }).mount('#app');
}
start().catch((error: unknown) => {
  const root = document.querySelector('#app');
  if (root) root.textContent = `Não foi possível abrir o Despesas. ${error instanceof Error ? error.message : 'Tente abrir novamente.'}`;
});
