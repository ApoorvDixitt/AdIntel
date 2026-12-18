import { config } from './config.js';
import { createServer } from './app.js';
import { collectorName } from './collectors/index.js';

const server = createServer();
server.listen(config.port, config.host, () => {
  const decisions = config.decisionsProvider === 'offline' ? 'offline rules (no key)' : `${config.decisionsProvider} ${config.decisionsModel}`;
  console.log(`AdIntel on http://${config.host}:${config.port}\n  ads from:  ${collectorName}\n  decisions: ${decisions}`);
});

for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => server.close(() => process.exit(0)));
