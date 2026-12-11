import type { Widen } from '../widen';

const hi = { hi: 'हिंदी', en: 'English', switchTo: 'English me dekhein' };

const en: Widen<typeof hi> = { hi: 'हिंदी', en: 'English', switchTo: 'हिंदी में देखें' };

export const lang = { hi, en };
