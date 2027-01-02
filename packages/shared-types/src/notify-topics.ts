import type { Role } from './enums';

/**
 * C271 — what a person may switch off on his phone. Everything that is not named here (orders, payments, calls, chat, safety,
 * assignments) always comes: somebody is waiting for the answer. Switched off means no push; the line still stands in the list.
 */
export const NOTIFY_TOPICS = ['STOCK_BACK', 'REVIEW_ASK', 'REWARD', 'REVIEW_NEW', 'TO_CHECK', 'SUMMARY'] as const;
export type NotifyTopic = (typeof NOTIFY_TOPICS)[number];

const TOPIC_OF: Record<string, NotifyTopic> = {
  'stock.back': 'STOCK_BACK',
  'review.request': 'REVIEW_ASK',
  'referral.reward': 'REWARD',
  'review.new': 'REVIEW_NEW',
  'review.waiting': 'TO_CHECK',
  'photo.waiting': 'TO_CHECK',
  'stock.low': 'SUMMARY',
  'digest.weekly': 'SUMMARY',
};
export const notifyTopic = (type: string): NotifyTopic | null => TOPIC_OF[type] ?? null;

const EVERYONE: readonly NotifyTopic[] = ['STOCK_BACK', 'REVIEW_ASK', 'REWARD'];
export function topicsFor(role: Role): readonly NotifyTopic[] {
  if (role === 'CUSTOMER') return EVERYONE;
  return role === 'ADMIN' || role === 'SUPERVISOR' ? [...EVERYONE, 'TO_CHECK', 'SUMMARY'] : [...EVERYONE, 'REVIEW_NEW'];
}

export interface NotifyChoice {
  topic: NotifyTopic;
  on: boolean;
}

interface Words {
  title: string;
  lead: string;
  always: string;
  topics: Record<NotifyTopic, string>;
}
const hi: Words = {
  title: 'फ़ोन पर कौन-सी सूचना आए',
  lead: 'जो बंद करेंगे वह फ़ोन पर नहीं बजेगी, पर इस सूची में दिखती रहेगी।',
  always: 'ऑर्डर, भुगतान, कॉल और बातचीत की सूचना हमेशा आएगी।',
  topics: {
    STOCK_BACK: 'ख़त्म हुआ सामान वापस आया',
    REVIEW_ASK: 'डिलीवरी के बाद स्टार देने की याद',
    REWARD: 'दोस्त बुलाने का इनाम मिला',
    REVIEW_NEW: 'किसी ने मुझे स्टार दिए',
    TO_CHECK: 'रिव्यू और फ़ोटो जाँचने हैं',
    SUMMARY: 'कम स्टॉक और हफ़्ते का सार',
  },
};
const en: Words = {
  title: 'Which notifications come to the phone',
  lead: 'What you switch off will not sound on the phone, but stays in this list.',
  always: 'Orders, payments, calls and chat always come.',
  topics: {
    STOCK_BACK: 'An item is back in stock',
    REVIEW_ASK: 'Reminder to rate after delivery',
    REWARD: 'Reward for inviting a friend',
    REVIEW_NEW: 'Somebody rated me',
    TO_CHECK: 'Reviews and photos to check',
    SUMMARY: 'Low stock and weekly summary',
  },
};
export const notifyWords = { hi, en };
