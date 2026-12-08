import { createApp } from './app';
import { config } from './config';
import { migrate } from './db/migrate';
import { ensureAdmin, seedDemo } from './seed';

async function main(): Promise<void> {
  await migrate();
  await ensureAdmin();
  if (config.seedDemo) await seedDemo();

  const app = createApp();
  app.listen(config.port, () => {
    console.log(`Alder API listening on http://localhost:${config.port}`);
  });
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
