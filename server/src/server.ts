import { startTracking } from './modules/shipments/gps.worker.js';
import { migrate } from './config/migrate.js';
import { connectDatabase } from './config/db.js';
import { createServer } from 'http';
import { createApp } from './app.js';
import { env } from './config/env.js';
import { initializeSocket } from './config/socket.js';
import mongoose from 'mongoose';
import { setTimeout as delay } from 'node:timers/promises';

async function bootstrap() {
  let initialized = false;
  const app = createApp(
    () => initialized && mongoose.connection.readyState === 1,
  );
  const httpServer = createServer(app);

  await new Promise<void>((resolve, reject) => {
    httpServer.once('error', reject);
    httpServer.listen(env.PORT, () => {
      httpServer.off('error', reject);
      resolve();
    });
  });
  for (;;) {
    try {
      await connectDatabase();
      break;
    } catch (error) {
      if (
        !(error instanceof Error) ||
        (![
          'MongooseServerSelectionError',
          'MongoServerSelectionError',
          'MongoNetworkError',
          'MongoNetworkTimeoutError',
        ].includes(error.name) &&
          !['ETIMEOUT', 'ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED'].includes(
            (error as NodeJS.ErrnoException).code ?? '',
          ))
      )
        throw error;
      console.warn('MongoDB unreachable. Retrying in 10 seconds.', error.name);
      await delay(10000);
    }
  }
  await migrate();
  initializeSocket(httpServer);
  const stopTracking = startTracking();
  httpServer.once('close', stopTracking);

  initialized = true;
  if (env.PROCUREMENT_SYNTHETIC_URI)
    console.log('Synthetic records enabled in Admin > Procurement.');
  console.log(`Server initialized on port ${env.PORT} (${env.NODE_ENV})`);
}

bootstrap().catch((e) => {
  console.error(
    'Server startup failed',
    e.name,
    e.code ?? 'Check the connection and replica set.',
  );
  process.exit(1);
});
