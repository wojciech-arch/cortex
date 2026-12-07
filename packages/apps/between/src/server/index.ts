import { Router } from 'express';
import type { AppServer } from '@cortex/platform-server';
import { migrations } from './migrations';
export { meta } from '../meta';
export const server: AppServer = () => ({ router: Router(), migrations });
