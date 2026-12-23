import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope, nextTick, shallowRef } from 'vue';
import type { TransferSample } from '@/stores/transfer';
import { targetViewOf } from './transferGraph';
import { SCALE_GLIDE_MS, useGlidingGraphView } from './useGlidingGraphView';

const at = (atEpochMs: number, download = 0): TransferSample => ({
  atEpochMs,
  download,
  upload: 0,
});

let prefersReducedMotion = false;
let scope = effectScope();

function glideOver(initial: TransferSample[]) {
  const samples = shallowRef<readonly TransferSample[]>(initial);
  const view = scope.run(() => useGlidingGraphView(samples))!;
  return { samples, view };
}

async function advance(ms: number) {
  await vi.advanceTimersByTimeAsync(ms);
}

beforeEach(() => {
  prefersReducedMotion = false;
  scope = effectScope();
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'performance', 'setTimeout'] });
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('reduce') && prefersReducedMotion,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});

afterEach(() => {
  scope.stop();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('useGlidingGraphView', () => {
  it('starts on the samples it is given without animating', () => {
    const initial = [at(0), at(1000)];
    expect(glideOver(initial).view.value).toEqual(targetViewOf(initial));
  });

  it('scrolls linearly toward a new sample over the gap since the previous one', async () => {
    const { samples, view } = glideOver([at(0), at(1000)]);
    samples.value = [...samples.value, at(2000)];
    await nextTick();

    await advance(500);
    expect(view.value.domain.endEpochMs).toBeGreaterThan(1400);
    expect(view.value.domain.endEpochMs).toBeLessThan(1600);

    await advance(600);
    expect(view.value).toEqual(targetViewOf(samples.value));
  });

  it('settles the y scale well before the scroll finishes', async () => {
    const { samples, view } = glideOver([at(0), at(2000)]);
    samples.value = [...samples.value, at(4000, 1_000_000)];
    await nextTick();

    await advance(SCALE_GLIDE_MS + 50);
    expect(view.value.yScaleMaxBytesPerSec).toBe(targetViewOf(samples.value).yScaleMaxBytesPerSec);
    expect(view.value.domain.endEpochMs).toBeLessThan(4000);
  });

  it('jumps straight to a sample that arrives after a long pause, like a hidden tab', async () => {
    const { samples, view } = glideOver([at(0), at(1000)]);
    samples.value = [...samples.value, at(60_000)];
    await nextTick();
    expect(view.value).toEqual(targetViewOf(samples.value));
  });

  it('jumps straight to new samples when reduced motion is preferred', async () => {
    prefersReducedMotion = true;
    const { samples, view } = glideOver([at(0), at(1000)]);
    samples.value = [...samples.value, at(2000)];
    await nextTick();
    expect(view.value).toEqual(targetViewOf(samples.value));
  });

  it('jumps straight to an emptied history', async () => {
    const { samples, view } = glideOver([at(0), at(1000)]);
    samples.value = [];
    await nextTick();
    expect(view.value).toEqual(targetViewOf([]));
  });
});
