import type { SupportMessage } from '@fb/shared-types';
import { chatClock, chatDay } from '@fb/shared-types/dist/chat-time';
import type { Lang } from '@/lib/i18n';

type TickWords = { sent: string; delivered: string; read: string };

/** ✓ sent · ✓✓ delivered · blue ✓✓ read (owner 19 Dec). */
function Ticks({ m, label, dark }: { m: SupportMessage; label: TickWords; dark: boolean }): React.ReactNode {
  if (!m.mine) return null;
  const state = m.read ? 'read' : m.delivered ? 'delivered' : 'sent';
  return (
    <span role="img" aria-label={label[state]} title={label[state]} className={`ml-1 inline-flex align-middle ${state === 'read' ? (dark ? 'text-sky-300' : 'text-sky-700') : dark ? 'text-white/75' : 'text-ink-3'}`}>
      <svg width={state === 'sent' ? 12 : 18} height="12" viewBox={state === 'sent' ? '0 0 12 12' : '0 0 18 12'} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M1.5 6.5 4.5 9.5 10.5 2.5" />
        {state === 'sent' ? null : <path d="M7.5 9.5 16.5 2.5" />}
      </svg>
    </span>
  );
}

/**
 * C231 (owner 27 Dec) — the messages of any conversation: one side right, the other left, the time and ticks in the corner of
 * the bubble, the day above the first message of each day. `right` says whose side is the right one; `who` names the writer
 * where that is not obvious.
 */
export function ChatLog({ messages, lang, right, who, ticks }: { messages: SupportMessage[]; lang: Lang; right: (m: SupportMessage) => boolean; who?: (m: SupportMessage) => string | null; ticks: TickWords }): React.ReactNode {
  return messages.map((m, i) => {
    const day = chatDay(m.createdAt, lang);
    const prev = messages[i - 1];
    const newDay = !prev || chatDay(prev.createdAt, lang) !== day;
    const mine = right(m);
    const name = who?.(m) ?? null;
    return (
      <div key={m.id} className="flex flex-col gap-1.5">
        {newDay ? <p className="mx-auto my-1 rounded-full bg-card px-3 py-0.5 text-sm text-ink-3 ring-1 ring-line">{day}</p> : null}
        {m.side === 'SYSTEM' ? (
          <p className="mx-auto max-w-[90%] rounded-lg bg-a-100 px-3 py-1.5 text-center text-sm text-ink-2">
            {m.body} <time dateTime={m.createdAt} className="whitespace-nowrap text-ink-3">{chatClock(m.createdAt)}</time>
          </p>
        ) : (
          <div className={`w-fit max-w-[85%] rounded-xl px-3 pb-1 pt-1.5 ${mine ? 'ml-auto rounded-tr-sm bg-em-700 text-white' : 'mr-auto rounded-tl-sm bg-card text-ink ring-1 ring-line'}`}>
            {name && (newDay || prev?.side !== m.side) ? <p className={`text-sm font-semibold ${mine ? 'text-white/85' : 'text-em-700'}`}>{name}</p> : null}
            <p className="whitespace-pre-wrap break-words text-base">{m.body}</p>
            <p className={`-mt-0.5 text-right text-xs tabular-nums ${mine ? 'text-white/85' : 'text-ink-3'}`}>
              <time dateTime={m.createdAt}>{chatClock(m.createdAt)}</time>
              <Ticks m={m} label={ticks} dark={mine} />
            </p>
          </div>
        )}
      </div>
    );
  });
}
