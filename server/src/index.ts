import { createApp } from './app.js';
import { config } from './config.js';

const app = createApp();
const server = app.listen(config.port, () => {
  console.log(`▶ YouTube TypeRacer API on http://localhost:${config.port}  (${config.env})`);
  if (!config.google.enabled) {
    console.log('  Google OAuth disabled — set GOOGLE_CLIENT_ID/SECRET in .env to enable feeds. URL paste still works.');
  }
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  });
}
