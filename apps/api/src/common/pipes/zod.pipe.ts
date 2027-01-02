import { Injectable, type PipeTransform } from '@nestjs/common';
import type { ZodTypeAny, z } from 'zod';
import { AppError } from '../errors';

const NAME_KEY = /(name|title|label)(hi|en)?$/i;
const MARKUP = /<\s*[a-z!/?]|\p{Cc}/iu;

/** Path of the first name-like field that carries markup or control characters. */
function markupInName(value: unknown, path: string[] = [], depth = 0): string | null {
  if (depth > 6 || value === null || typeof value !== 'object') return null;
  for (const [key, v] of Object.entries(value)) {
    if (typeof v === 'string' && NAME_KEY.test(key) && MARKUP.test(v)) return [...path, key].join('.');
    const deeper = markupInName(v, [...path, key], depth + 1);
    if (deeper) return deeper;
  }
  return null;
}

/**
 * Zod validation with whitelist semantics: z.object() strips unknown keys by default, so a
 * client-sent `role`, `userId`, `paid`, `price` etc. never reaches a controller (matrix §0 layer 2).
 * Names are printed on every screen, bill and push, so markup in one is refused here, once for the whole API (C265).
 * Use per-parameter: @Body(new ZodPipe(Schema)).
 */
@Injectable()
export class ZodPipe<S extends ZodTypeAny> implements PipeTransform<unknown, z.infer<S>> {
  constructor(private readonly schema: S) {}
  transform(value: unknown): z.infer<S> {
    const r = this.schema.safeParse(value ?? {});
    if (r.success) {
      const field = markupInName(r.data);
      if (!field) return r.data;
      throw new AppError('VALIDATION_FAILED', {}, { hi: 'नाम में < > वाला कोड नहीं लिख सकते', en: 'A name cannot contain code such as < >', field });
    }
    const first = r.error.issues[0];
    // Our schemas carry plain-Hindi messages ("पिन कोड 6 अंकों का…") — show that instead of the generic line.
    const custom = first && /[\u0900-\u097F]/.test(first.message) ? first.message : undefined;
    throw new AppError('VALIDATION_FAILED', {}, {
      hi: custom,
      field: first?.path.join('.') || undefined,
      data: { issues: r.error.issues.slice(0, 10).map((i) => ({ field: i.path.join('.'), message: i.message })) },
    });
  }
}
