import type { Context } from 'hono';
import type { Ctx } from './context';
import type { Env } from './types';

export interface HonoEnv {
  Bindings: Env;
  Variables: {
    ctx: Ctx;
  };
}

export type AppContext = Context<HonoEnv>;
