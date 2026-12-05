import { Router } from 'express';
import type { AppServer } from '@cortex/platform-server';
import { adminRouter } from './admin-routes';
import { migrations } from './migrations';
import { DEFAULT_PERSONA, SCENARIOS } from './persona';
import { userRouter } from './routes';
import { deleteUserData } from './sessions';

export { meta } from '../meta';

export const server: AppServer = (ctx) => {
  const router = Router();
  router.use('/admin', adminRouter(ctx));
  router.use('/', userRouter(ctx));
  return {
    router,
    migrations,
    prompts: { persona: DEFAULT_PERSONA },
    scenarios: SCENARIOS,
    onUserDeleted: (userId) => deleteUserData(ctx.db, userId),
  };
};
