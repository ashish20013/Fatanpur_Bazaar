'use client';

import { useEffect, useRef } from 'react';

/**
 * C227 — the same for short plain lists (my orders, schools, reviews, blog): the next page's own rows are taken from that
 * page and put under these. `id` names the list on both pages. Rows are links and text only, so nothing needs to be wired up.
 */
export function MoreRows({ id, href, pages, page = 1, className }: { id: string; href: string; pages: number; page?: number; className?: string }): React.ReactNode {
  const list = useRef<HTMLUListElement>(null);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let next = page + 1;
    let busy = false;
    if (next > pages || !end.current) return;
    const io = new IntersectionObserver(
      (e) => {
        if (!e[0]?.isIntersecting || busy) return;
        busy = true;
        void fetch(`${href}${href.includes('?') ? '&' : '?'}page=${next}`, { credentials: 'same-origin' })
          .then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))))
          .then((html) => {
            const rows = new DOMParser().parseFromString(html, 'text/html').querySelectorAll(`#${id} > li`);
            list.current?.append(...rows);
            next += 1;
            if (next > pages || !rows.length) io.disconnect();
            else if (end.current) {
              // still in view after a short page: ask again
              io.unobserve(end.current);
              io.observe(end.current);
            }
          })
          .catch(() => undefined) // the next scroll tries again
          .finally(() => (busy = false));
      },
      { rootMargin: '600px 0px' },
    );
    io.observe(end.current);
    return () => io.disconnect();
  }, [href, id, page, pages]);
  if (pages <= page) return null;
  return (
    <>
      <ul ref={list} className={className} />
      <div ref={end} />
    </>
  );
}
