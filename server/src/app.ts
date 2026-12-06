import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { config } from './config.js';
import { errorHandler, notFound } from './middleware/errorHandler.js';
import { authRouter } from './routes/auth.js';
import { transcriptRouter } from './routes/transcript.js';
import { youtubeRouter } from './routes/youtube.js';

export function createApp(): Express {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(
    helmet({
      crossOriginEmbedderPolicy: false,
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", 'https://www.youtube.com', 'https://s.ytimg.com'],
          frameSrc: ['https://www.youtube.com', 'https://www.youtube-nocookie.com'],
          imgSrc: ["'self'", 'data:', 'https://i.ytimg.com', 'https://*.ggpht.com', 'https://*.googleusercontent.com'],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com'],
          connectSrc: ["'self'"],
          // Only force https sub-resources when the app is actually served over TLS.
          upgradeInsecureRequests: config.clientUrl.startsWith('https://') ? [] : null,
        },
      },
    }),
  );
  app.use(cors({ origin: config.clientUrl, credentials: true }));
  app.use(cookieParser());
  // Pasted caption files can be larger than ordinary JSON bodies.
  app.use('/api/transcript', express.json({ limit: '600kb' }));
  app.use(express.json({ limit: '100kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, oauthEnabled: config.google.enabled });
  });
  app.use('/api/auth', authRouter);
  app.use('/api/youtube', youtubeRouter);
  app.use('/api/transcript', transcriptRouter);
  app.use('/api', notFound);

  // Production: serve the built React app from the same origin.
  const clientDist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../client/dist');
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist, { index: false, maxAge: '1h' }));
    app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(path.join(clientDist, 'index.html')));
  }

  app.use(errorHandler);
  return app;
}
