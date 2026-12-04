import { lazy, Suspense } from "react";
import { cn } from "@/lib/cn";
import { SkeletonText } from "./PageSkeleton";

/* ── Markdown, loaded on first use ───────────────────────────────────────────────────────────────────
 * The renderer (react-markdown + remark-gfm + rehype-sanitize, ~160 KB) lives in markdownRender.tsx and
 * loads the first time something renders markdown. The always-mounted detail panel imports this module,
 * which used to pull the whole renderer into the startup JavaScript a phone parses before the first screen,
 * though nothing shows markdown until an item is opened. main.tsx warms it once the app is idle, so the
 * first README normally renders without any wait. */

type Props = { children: string; className?: string };

const load = () => import("./markdownRender");
let pending: ReturnType<typeof load> | null = null;

/** Fetch the renderer ahead of time (idle warm-up). Safe to call repeatedly. */
export const preloadMarkdown = () =>
  (pending ??= load().catch((err: unknown) => {
    pending = null; // a later render may retry
    throw err;
  }));

/** If the renderer can't load (e.g. a stale web shell after a redeploy), show the text rather than
 *  crash: the detail panel sits outside the page error boundary, so a throw here would blank the app. */
function PlainText({ children, className }: Props) {
  return <div className={cn("min-w-0 whitespace-pre-wrap break-words text-[14px] leading-relaxed [overflow-wrap:anywhere]", className)}>{children}</div>;
}

const Renderer = lazy(() =>
  preloadMarkdown()
    .then((m) => ({ default: m.Markdown }))
    .catch(() => ({ default: PlainText })),
);

/** Sanitized markdown renderer (README / SKILL.md / notes) — see markdownRender.tsx. */
export function Markdown(props: Props) {
  return (
    <Suspense fallback={<SkeletonText lines={4} className={cn("py-1", props.className)} />}>
      <Renderer {...props} />
    </Suspense>
  );
}
