import { startTracking } from './modules/shipments/gps.worker.js';
import { migrate } from './config/migrate.js';
import { connectDatabase } from './config/db.js';
import { createServer } from 'http';
import { createApp } from './app.js';
import { env } from './config/env.js';
import { initializeSocket } from './config/socket.js';

async function bootstrap() {
  await connectDatabase();
  await migrate();
  const app = createApp();
  const httpServer = createServer(app);

  initializeSocket(httpServer);
  const stopTracking = startTracking();
  httpServer.once('close', stopTracking);

  httpServer.listen(env.PORT, () => {
    console.log(`Server initialized on port ${env.PORT} (${env.NODE_ENV})`);
  });
}

bootstrap().catch((e) => {
  console.error(
    'Database startup failed',
    e.name,
    e.code ?? 'Check the connection and replica set.',
  );
  process.exit(1);
});
