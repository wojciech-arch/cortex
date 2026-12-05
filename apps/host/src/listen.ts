import type { Server } from 'node:http';
import type { Express } from 'express';
import type { Logger } from '@cortex/platform-core';

export interface ListenOptions { port: number; host: string; apps: string[] }

// Express 5 hands a listen error (EADDRINUSE, EACCES) to this callback; without the check it would log "listening".
export function listen(app: Express, opts: ListenOptions, log: Logger, exit: (code: number) => void = (code) => process.exit(code)): Server {
  return app.listen(opts.port, opts.host, (err?: Error) => {
    if (err) {
      log.error('listen failed', { port: opts.port, host: opts.host, error: err.message, hint: 'port in use? set PORT in .env' });
      exit(1);
      return;
    }
    log.info('listening', { port: opts.port, host: opts.host, apps: opts.apps });
  });
}
