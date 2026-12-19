import { createApp } from 'vue';
import { socket } from '@/plugins/socket';
import App from './App.vue';
import { registerPlugins } from './plugins';
import '@fontsource/roboto-mono/400.css';
import './assets/style.css';

if (import.meta.env.DEV) {
  const baseTitle = document.title || 'BK Machine';
  document.title = `[DEV] ${baseTitle}`;
}

const app = createApp(App);
registerPlugins(app);
app.mount('#app');

// The server sends its version on every connect. A different one after a reconnect means it was
// updated, so reload into the new build.
let version: string | undefined;
socket.on('version', (next: string) => {
  if (!version) version = next;
  else if (next !== version) location.reload();
});
