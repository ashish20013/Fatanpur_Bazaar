/** Half an emoji (a text cut in the middle, or sent on purpose) is no character: MariaDB refuses JSON that holds one. */
const HALF = /(?<!\\)((?:\\\\)*)\\ud[89a-f][0-9a-f]{2}/g;

/** JSON for a JSON column. */
export function dbJson(v: unknown): string {
  return JSON.stringify(v).replace(HALF, '$1\\ufffd');
}

/** Options of the JSON body parser: no broken text gets past the door. */
export const JSON_BODY = { limit: '1mb', reviver: (_key: string, v: unknown): unknown => (typeof v === 'string' ? v.replace(/\p{Surrogate}/gu, '\ufffd') : v) };
