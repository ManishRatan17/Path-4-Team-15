import { connectDatabase } from './config/db.js';
import { createServer } from 'http';
import { createApp } from './app.js';
import { env } from './config/env.js';
import { initializeSocket } from './config/socket.js';

async function bootstrap() {
  await connectDatabase();
  const app = createApp();
  const httpServer = createServer(app);

  initializeSocket(httpServer);

  httpServer.listen(env.PORT, () => {
    console.log(`Server initialized on port ${env.PORT} (${env.NODE_ENV})`);
  });
}

bootstrap();
