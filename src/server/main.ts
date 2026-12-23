import { bootstrap } from './auth.ts';
import { buildApp } from './app.ts';
import { config } from './config.ts';
import { Db } from './db.ts';
import { Store } from './store.ts';
import { VisionThread } from './vision-thread.ts';

const db = new Db(config.dataDir);
await bootstrap(db, config.user, config.password, console.log);
const store = new Store(db, new VisionThread(config.modelDir, config.threads), config.dataDir);
const app = await buildApp(db, store, { webDir: config.webDir, logger: true });
await app.listen({ host: config.host, port: config.port });
console.log(`Zwirn ${config.revision} auf http://${config.host}:${config.port}`);
void store.measure();
// Photos that were waiting when the server stopped
void store.work();

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    await app.close();
    db.raw.close();
    process.exit(0);
  });
}
