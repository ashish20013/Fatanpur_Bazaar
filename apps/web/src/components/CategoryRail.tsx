"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import type { RootCategory } from "@fb/shared-types";
import type { Lang } from "@/lib/i18n";
import { pickNs } from "@/lib/i18n/pick";
import { common as nsCommon } from "@/lib/i18n/ns/common";
import { rail as nsRail } from "@/lib/i18n/ns/rail";
import { toneFor } from "@/lib/tones";
import { imageUrl } from "@/lib/format";
import { PUBLIC_API_URL } from "@/lib/env";
import { ColourArt } from "./icons";
import { SafeImg } from "./SafeImg";

/** Pixels per second the rail travels on its own. One medallion crosses a phone in ~8 s. */
const DRIFT_PX_PER_S = 11;

/**
 * The category rail under the header: round medallions (picture + name) that drift slowly
 * right → left (owner's brief), and that you can also slide yourself at any moment.
 *
 * The drift moves the row's real scroll position rather than sliding it with a CSS transform.
 * That matters: a transform has to sit inside an `overflow: hidden` box, which is exactly a box a
 * finger cannot swipe — the rail would look draggable and refuse to be dragged. Driving scrollLeft
 * keeps the row natively scrollable the whole time, so the very first swipe works, on a cheap
 * phone as on a mouse.
 *
 *  • the list is rendered twice while drifting; on passing the halfway mark we subtract half the
 *    width, which lands on identical content, so it loops without a visible jump;
 *  • a finger or mouse resting on it pauses it, so a tap lands on what you aimed at;
 *  • swiping, wheel-scrolling or keyboard use stops it for good — once someone steers, the rail
 *    stops steering itself;
 *  • with "reduce motion", with fewer than five categories, on a category page, or with no JS at
 *    all, it never drifts and is simply a scrollable row.
 */
// "Coming soon" sheet for a category that is not open yet — loaded only when one is tapped.
const RailSoonSheet = dynamic(() => import("./RailSoonSheet"), { ssr: false });

export function CategoryRail({
  lang,
  roots,
  active: activeProp,
  supportPhone,
}: {
  lang: Lang;
  roots: RootCategory[];
  active?: string | null;
  supportPhone: string;
}): React.ReactNode {
  const t = pickNs(lang, { common: nsCommon, rail: nsRail });
  const path = usePathname();
  const seg = path.split("/")[1] ?? "";
  // a feature's category has its own address (/bhav/mandi); everything else is /<slug>
  const active =
    activeProp ??
    roots.find((r) =>
      r.href
        ? path === r.href || path.startsWith(`${r.href}/`)
        : r.slug === seg,
    )?.slug ??
    null;
  const [drift, setDrift] = useState(false);
  const [paused, setPaused] = useState(false);
  const [soon, setSoon] = useState<RootCategory | null>(null);
  // Track which category images failed so we fall back to the icon medallion.
  const [failedImgs, setFailedImgs] = useState<Set<number>>(() => new Set());
  const markImgFailed = useCallback((id: number) => {
    setFailedImgs((prev) => {
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  }, []);
  const box = useRef<HTMLDivElement>(null);
  // Read inside the animation frame so pausing does not tear down and restart the loop.
  const pausedRef = useRef(false);
  pausedRef.current = paused;

  useEffect(() => {
    const reduce = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    if (reduce || roots.length < 5 || active) return;
    setDrift(true);
  }, [roots.length, active]);

  useEffect(() => {
    const el = box.current;
    if (!drift || !el) return;
    let frame = 0;
    let last = 0;
    // scrollLeft is rounded by some browsers; keeping our own sub-pixel position stops a slow
    // drift from rounding to zero every frame and standing still.
    let pos = el.scrollLeft;
    const step = (now: number): void => {
      if (last === 0) last = now;
      // A backgrounded tab hands back one huge delta; cap it or the rail jumps on return.
      const dt = Math.min(100, now - last);
      last = now;
      if (!pausedRef.current && !document.hidden) {
        const half = el.scrollWidth / 2;
        pos += (DRIFT_PX_PER_S * dt) / 1000;
        if (half > 0 && pos >= half) pos -= half;
        el.scrollLeft = pos;
      } else {
        pos = el.scrollLeft;
      }
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [drift]);

  // A visible active category should be in view on category pages.
  useEffect(() => {
    if (!active || !box.current) return;
    box.current
      .querySelector<HTMLElement>(`[data-slug="${CSS.escape(active)}"]`)
      ?.scrollIntoView({ inline: "center", block: "nearest" });
  }, [active]);

  /*
   * Hand the rail over to the person. The second copy of the list is about to be unmounted, so if
   * they were looking at it the row would shorten under them and the browser would clamp the
   * scroll position — the rail would visibly jump backwards at the exact moment they touched it.
   * Both halves show the same categories, so stepping back one half first keeps the same
   * medallions under the finger.
   */
  const stop = (): void => {
    const el = box.current;
    const half = el ? el.scrollWidth / 2 : 0;
    if (el && half > 0 && el.scrollLeft >= half) el.scrollLeft -= half;
    setDrift(false);
  };
  const name = (c: RootCategory): string =>
    lang === "hi" ? (c.nameHi ?? c.name) : c.name;

  const item = (c: RootCategory, dup: boolean): React.ReactNode => {
    const tone = toneFor(c.slug);
    const isActive = active === c.slug;
    const photo = failedImgs.has(c.id)
      ? null
      : imageUrl(c.image, PUBLIC_API_URL);
    const iconFallback = (
      <span className="grid h-full w-full place-items-center">
        <ColourArt
          name={`cat-${c.slug}`}
          fallback={c.icon ?? "basket"}
          size={36}
          className="sm:h-[40px] sm:w-[40px] lg:h-[30px] lg:w-[30px]"
        />
      </span>
    );
    const medal = (
      <>
        <span
          className={`relative block h-[56px] w-[56px] overflow-hidden rounded-lg transition-transform duration-150 group-hover:-translate-y-0.5 sm:h-[64px] sm:w-[64px] lg:h-[50px] lg:w-[50px] ${isActive ? "ring-2 ring-au-500 ring-offset-2 ring-offset-paper" : "ring-1 ring-au-300/70"} ${c.upcoming ? "opacity-60 grayscale-[35%]" : ""}`}
          style={photo ? undefined : { background: tone.bg, color: tone.fg }}
        >
          {photo ? (
            <SafeImg
              src={photo}
              alt=""
              width={320}
              height={320}
              loading="lazy"
              decoding="async"
              className="h-full w-full object-cover"
              onFail={() => markImgFailed(c.id)}
              fallback={iconFallback}
            />
          ) : (
            iconFallback
          )}
          {c.upcoming ? (
            <span className="absolute bottom-1 left-1/2 -translate-x-1/2 rounded-sm bg-au-500 px-1.5 text-[10px] font-semibold leading-4 text-em-900">
              {t.rail.upcoming}
            </span>
          ) : null}
        </span>
        <span
          className={`line-clamp-1 w-[56px] text-center text-[10px] leading-tight -mt-0.5 pt-1 lg:mt-0 sm:w-[64px] sm:text-[11px] lg:w-[50px] lg:text-[10px] ${isActive ? "font-semibold text-em-800" : "text-ink-2"}`}
        >
          {name(c)}
        </span>
      </>
    );
    const cls =
      "group flex shrink-0 flex-col items-center gap-0.5 px-1 py-0.5 no-underline sm:gap-0.5 sm:px-1 lg:gap-0 lg:px-0.5";
    return (
      <li
        key={`${c.id}${dup ? "-d" : ""}`}
        data-slug={dup ? undefined : c.slug}
        aria-hidden={dup || undefined}
      >
        {c.upcoming ? (
          <button
            type="button"
            tabIndex={dup ? -1 : 0}
            onClick={() => setSoon(c)}
            className={cls}
          >
            {medal}
          </button>
        ) : (
          <Link
            href={c.href ?? `/${c.slug}`}
            prefetch={c.href ? false : undefined}
            tabIndex={dup ? -1 : 0}
            className={cls}
            aria-current={isActive ? "page" : undefined}
          >
            {medal}
          </Link>
        )}
      </li>
    );
  };

  // Checkout / cart / login are a funnel — no distractions there.
  if (!roots.length || /^\/(checkout|cart|login)(\/|$)/.test(path)) return null;
  return (
    <nav
      aria-label={t.rail.title}
      className="border-b border-line bg-paper-2/70"
    >
      <div
        ref={box}
        className="fb-container fb-rail fb-scroll-x py-0.5 md:py-1 lg:py-0.5"
        onPointerDown={() => setPaused(true)}
        onPointerUp={() => setPaused(false)}
        onPointerCancel={stop}
        onPointerLeave={() => setPaused(false)}
        onTouchMove={stop}
        onWheel={stop}
        onKeyUp={stop}
        style={
          drift
            ? {
                maskImage:
                  "linear-gradient(90deg, transparent, #000 4%, #000 96%, transparent)",
              }
            : undefined
        }
      >
        <ul className="flex w-max gap-0.5 sm:gap-1 lg:gap-0.5">
          {roots.map((c) => item(c, false))}
          {/* Second copy so the loop lands on identical content instead of snapping back. */}
          {drift ? roots.map((c) => item(c, true)) : null}
        </ul>
      </div>
      {soon ? (
        <RailSoonSheet
          lang={lang}
          title={t.rail.upcomingTitle(name(soon))}
          supportPhone={supportPhone}
          onClose={() => setSoon(null)}
        />
      ) : null}
    </nav>
  );
}
