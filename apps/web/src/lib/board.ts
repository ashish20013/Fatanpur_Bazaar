import { notFound } from 'next/navigation';
import type { BoardKind, BoardPost, BoardWords, PageMeta } from '@fb/shared-types';
import { boardWords } from '@fb/shared-types';
import { ApiError, api, apiPaged } from './api';
import { formatDate } from './format';
import type { Lang } from './i18n';
import { accessToken } from './session';

export const boardText = (lang: Lang): BoardWords => boardWords[lang];

/** Asked afresh each time and with the reader's own login: a post is to be seen the moment it is sent. */
export async function boardPage(path: string): Promise<{ items: BoardPost[]; meta: PageMeta }> {
  return apiPaged<BoardPost>(path, { token: await accessToken() }).catch(gone);
}
export async function boardPost(id: number): Promise<BoardPost> {
  return api<BoardPost>(`/board/posts/${id}`, { token: await accessToken() }).catch(gone);
}
function gone(e: unknown): never {
  if (e instanceof ApiError && e.status === 404) notFound();
  throw e;
}

/** "12 जनवरी 2027" */
export const dayText = (d: string | null, lang: Lang): string => (d ? formatDate(`${d}T12:00:00+05:30`, lang).split(' · ')[0]! : '');
export const placeText = (p: BoardPost, lang: Lang): string => (lang === 'hi' ? (p.villageHi ?? p.villageText) : p.villageText) ?? '';
/** Words for search engines, in Hindi like the rest of the site. */
export const BOARD_SEO: Record<BoardKind, { title: string; description: string }> = {
  KHAD: { title: 'खाद गोदाम की खबर', description: 'रानीगंज, प्रतापगढ़ के गाँवों में यूरिया, DAP, NPK और बीज किस गोदाम या समिति पर मिल रहा है, गाँव के लोगों की ताज़ी सूचना।' },
  SCHEME: { title: 'सरकारी योजनाएँ', description: 'केंद्र और उत्तर प्रदेश सरकार की योजनाएँ: किसे लाभ मिलेगा, कौन से काग़ज़ लगेंगे, आख़िरी तारीख़ और सरकारी वेबसाइट का लिंक।' },
  JOB: { title: 'सरकारी और प्राइवेट नौकरी', description: 'सरकारी और प्राइवेट भर्ती: आख़िरी तारीख़, योग्यता, एडमिट कार्ड, परीक्षा की तारीख़ और परिणाम, सरकारी वेबसाइट के लिंक के साथ।' },
  LAWYER: { title: 'वकीलों की सूची', description: 'रानीगंज और प्रतापगढ़ की अदालतों के वकील: बार काउंसिल नंबर, अदालत, तहसील, पढ़ाई और किस तरह के मुक़दमे देखते हैं।' },
  LAND: { title: 'खेत, प्लॉट और मकान', description: 'रानीगंज, प्रतापगढ़ के गाँवों में बिकने वाले खेत, प्लॉट और मकान। हर जगह की लोकेशन वहीं खड़े होकर ली गई, बेचने वाले से सीधी बातचीत।' },
};
