import { INestApplicationContext } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import Redis from 'ioredis';
import { ServerOptions } from 'socket.io';

// socket.io has its own CORS setting, separate from app.enableCors().
// With REDIS_URL set, rooms and broadcasts are shared between server instances: an event published by
// instance A reaches browsers connected to instance B. Without it, everything stays in this process.
export class SyncIoAdapter extends IoAdapter {
  private adapterConstructor?: ReturnType<typeof createAdapter>;
  private readonly clients: Redis[] = [];

  constructor(
    app: INestApplicationContext,
    private readonly origins: string[],
  ) {
    super(app);
  }

  connectToRedis(url: string) {
    const pub = new Redis(url, { maxRetriesPerRequest: null });
    const sub = pub.duplicate();
    pub.on('error', () => undefined); // reconnects on its own; do not crash the API on a Redis blip
    sub.on('error', () => undefined);
    this.clients.push(pub, sub);
    this.adapterConstructor = createAdapter(pub, sub);
  }

  createIOServer(port: number, options?: ServerOptions) {
    const server = super.createIOServer(port, { ...options, cors: { origin: this.origins } });
    if (this.adapterConstructor) server.adapter(this.adapterConstructor);
    return server;
  }

  override async dispose() {
    await super.dispose();
    this.clients.forEach((c) => c.disconnect());
  }
}
