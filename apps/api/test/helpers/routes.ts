import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { ModulesContainer } from '@nestjs/core';
import type { TestApp } from './app';
import { ANY_PERMISSIONS, IS_PUBLIC, OPTIONAL_AUTH, PERMISSIONS, ROLES } from '../../src/common/decorators';

export interface Route {
  key: string;
  method: string;
  path: string;
  url: string;
  open: 'PUBLIC' | 'OPTIONAL' | null;
  roles: string[];
  perms: string[];
}

/** Every route the server really has, read from the running app. `path` still has its `:names`. */
export function allRoutes(t: TestApp): Route[] {
  const routes: Route[] = [];
  const seen = new Set<string>();
  for (const m of t.app.get(ModulesContainer).values())
    for (const c of m.controllers.values()) {
      const cls = c.metatype as unknown as { prototype: Record<string, unknown> };
      if (!cls?.prototype) continue;
      const bases = [Reflect.getMetadata(PATH_METADATA, cls) ?? ''].flat() as string[];
      for (const name of Object.getOwnPropertyNames(cls.prototype)) {
        const h = cls.prototype[name];
        if (typeof h !== 'function' || Reflect.getMetadata(METHOD_METADATA, h) === undefined) continue;
        const method = RequestMethod[Reflect.getMetadata(METHOD_METADATA, h) as number]!;
        const meta = <T>(k: string): T | undefined => Reflect.getMetadata(k, h) ?? Reflect.getMetadata(k, cls);
        for (const base of bases)
          for (const p of [Reflect.getMetadata(PATH_METADATA, h) ?? ''].flat() as string[]) {
            const path = `/${[base, p].map((x) => x.replace(/^\/|\/$/g, '')).filter(Boolean).join('/')}`;
            const key = `${method} ${path}`;
            if (seen.has(key)) continue;
            seen.add(key);
            routes.push({ key, method, path: `/v1${path}`, url: `/v1${path.replace(/:[A-Za-z]+(\([^)]*\))?/g, '1').replace(/\*\w*/g, 'x')}`, open: meta(IS_PUBLIC) ? 'PUBLIC' : meta(OPTIONAL_AUTH) ? 'OPTIONAL' : null, roles: meta<string[]>(ROLES) ?? [], perms: [...(meta<string[]>(PERMISSIONS) ?? []), ...((Reflect.getMetadata(ANY_PERMISSIONS, h) as string[] | undefined) ?? [])] });
          }
      }
    }
  return routes.sort((a, b) => a.key.localeCompare(b.key));
}
