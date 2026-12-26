/** Literal string types → string, so the English side may say anything but must have every key. */
export type Widen<T> = T extends string
  ? string
  : T extends (...args: infer A) => infer R
    ? (...args: A) => R
    : { -readonly [K in keyof T]: Widen<T[K]> };
