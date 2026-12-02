import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { getDb } from './server/db.ts';
import { createApiRouter } from './server/routes.ts';
import { seedDemoData } from './server/seed.ts';

async function startServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  const db = getDb();
  if (process.env.SEED_DEMO_DATA !== 'false') {
    seedDemoData(db);
  }

  app.use('/api', createApiRouter(db));

  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(process.cwd(), 'dist');

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number.parseInt(process.env.PORT || '3000', 10) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`AshesiSpace server listening on http://localhost:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start AshesiSpace server:', err);
  process.exit(1);
});
