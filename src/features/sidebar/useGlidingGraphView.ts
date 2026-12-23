import { shallowRef, watch, type Ref } from 'vue';
import { usePreferredReducedMotion, useRafFn } from '@vueuse/core';
import type { TransferSample } from '@/stores/transfer';
import { blendViews, targetViewOf, type GraphView } from './transferGraph';

export const MAX_SCROLL_GLIDE_MS = 10_000;
export const SCALE_GLIDE_MS = 600;

const easeInOutCubic = (progress: number) =>
  progress < 0.5 ? 4 * progress ** 3 : 1 - (-2 * progress + 2) ** 3 / 2;

/**
 * The graph trails the newest sample by one poll gap and scrolls toward it linearly over
 * that gap, so the next sample arrives as the scroll ends and the motion never stalls.
 */
export function useGlidingGraphView(samples: Ref<readonly TransferSample[]>) {
  const view = shallowRef<GraphView>(targetViewOf(samples.value));
  const reducedMotion = usePreferredReducedMotion();
  let glideFrom = view.value;
  let glideTo = view.value;
  let glideStartedAt = 0;
  let scrollGlideMs = 0;

  const frames = useRafFn(
    ({ timestamp }) => {
      const elapsedMs = Math.max(0, timestamp - glideStartedAt);
      const scrollProgress = Math.min(1, elapsedMs / scrollGlideMs);
      const scaleProgress = Math.min(1, elapsedMs / Math.min(SCALE_GLIDE_MS, scrollGlideMs));
      view.value = blendViews(glideFrom, glideTo, scrollProgress, easeInOutCubic(scaleProgress));
      if (scrollProgress === 1 && scaleProgress === 1) frames.pause();
    },
    { immediate: false },
  );

  watch(samples, (next, previous) => {
    const target = targetViewOf(next);
    const [newest, beforeNewest] = [next.at(-1), next.at(-2)];
    const gapMs = newest && beforeNewest ? newest.atEpochMs - beforeNewest.atEpochMs : 0;
    const canGlide =
      reducedMotion.value !== 'reduce' &&
      previous.length > 0 &&
      gapMs > 0 &&
      gapMs <= MAX_SCROLL_GLIDE_MS;
    if (!canGlide) {
      frames.pause();
      view.value = target;
      return;
    }
    glideFrom = view.value;
    glideTo = target;
    glideStartedAt = performance.now();
    scrollGlideMs = gapMs;
    frames.resume();
  });

  return view;
}
