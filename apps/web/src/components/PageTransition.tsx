import { memo, Suspense } from "react";
import { useLocation, useOutlet } from "react-router-dom";
import { motion } from "motion/react";
import { PageSkeleton, skeletonFor } from "./PageSkeleton";
import { cn } from "@/lib/cn";
import { DUR, EASE } from "@/lib/motion";

/**
 * Route-level enter animation around the shell's routed content. The key is the first two path segments,
 * so query changes don't re-mount the page; only real page swaps animate. Drive V2 AND GitHub are each a
 * single self-routing wildcard module (`/drive-v2/*`, `/github/*`) that owns its own sub-page switching,
 * so each shares ONE key across its sub-routes; otherwise navigating within the module would unmount and
 * remount the whole thing (resetting its state, effects and fetches).
 *
 * The new page mounts at once and eases in (fade + 6px rise, transform + opacity only); the old one
 * leaves immediately. Waiting for an exit fade first (AnimatePresence mode="wait") added ~120ms to every
 * navigation plus a few near-blank frames between the two pages, which read as lag on phones; starting
 * the fade part-way keeps even the first frame filled. Under reduced motion MotionConfig keeps the fade.
 *
 * Memoised: it takes no props from the shell, so shell-only state (opening the drawer, banners) doesn't
 * re-render the whole routed page, and the drawer starts moving on the very next frame.
 */
const enter = {
  hidden: { opacity: 0.35, y: 6 },
  show: { opacity: 1, y: 0, transition: { duration: DUR.base, ease: EASE.standard } },
};

export const PageTransition = memo(function PageTransition({ className }: { className?: string }) {
  const { pathname } = useLocation();
  const outlet = useOutlet();
  const key = pathname.startsWith("/drive-v2")
    ? "/drive-v2"
    : pathname.startsWith("/github")
      ? "/github"
      : pathname.split("/").slice(0, 3).join("/");
  return (
    <motion.div key={key} variants={enter} initial="hidden" animate="show" className={cn("min-h-full", className)}>
      {/* Lazy-loaded pages (see main.tsx) show the same route-shaped skeleton as the first hydrate while
          their chunk loads, so a first visit looks like where it's going instead of a blank frame. */}
      <Suspense fallback={<PageSkeleton variant={skeletonFor(pathname)} />}>{outlet}</Suspense>
    </motion.div>
  );
});
