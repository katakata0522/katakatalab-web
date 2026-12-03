import { registerToolUpdates } from '../../pwa-update-client.js?v=20261201-1';

const toolRoot = new URL('../', import.meta.url);
registerToolUpdates(new URL('sw.js', toolRoot).href, toolRoot.href, () => {
  const fields = document.querySelectorAll('textarea, input[type="text"], input[type="email"], input[type="tel"], input[type="url"], input[type="file"]');
  return !Array.from(fields).some(field => field.value && field.value !== field.defaultValue);
});
