import { AsyncLocalStorage } from 'node:async_hooks';
import type { NextFunction, Request, Response } from 'express';

/** Which door this request came through. The app says so in a header; it only ever hides things, so it needs no proof. */
interface Door {
  app: boolean;
  /** categories the owner keeps out of the app — filled in by ComplianceService, which every listing asks first */
  hidden: ReadonlySet<number>;
}
const NONE: ReadonlySet<number> = new Set();
const store = new AsyncLocalStorage<Door>();

export function clientScope(req: Request, _res: Response, next: NextFunction): void {
  store.run({ app: req.headers['x-platform'] === 'ANDROID', hidden: NONE }, next);
}

export const fromApp = (): boolean => store.getStore()?.app === true;
export const hiddenCategories = (): ReadonlySet<number> => store.getStore()?.hidden ?? NONE;
export function hideCategories(ids: ReadonlySet<number>): void {
  const s = store.getStore();
  if (s) s.hidden = ids;
}
