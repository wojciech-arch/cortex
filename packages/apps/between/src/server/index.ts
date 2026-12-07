import { Router } from 'express';
import type { AppServer } from '@cortex/platform-server';
import { adminRouter } from './admin-routes';
import { deleteUserData } from './discussions';
import { migrations } from './migrations';
import { PROMPTS } from './prompts';
import { userRouter } from './routes';
import { SCENARIOS } from './scenarios';

export { meta } from '../meta';

export const server: AppServer = (ctx) => {
  const router = Router();
  router.use('/admin', adminRouter(ctx));
  router.use('/', userRouter(ctx));
  return {
    router,
    migrations,
    prompts: PROMPTS,
    scenarios: SCENARIOS,
    onUserDeleted: (userId) => deleteUserData(ctx.db, userId, new Date()),
  };
};
