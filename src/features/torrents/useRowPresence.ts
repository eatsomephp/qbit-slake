import { computed, shallowRef, watch, type Ref } from 'vue';
import { usePreferredReducedMotion } from '@vueuse/core';
import type { Torrent } from '@/types/app';

const ROW_ENTER_MS = 700;
const ROW_LEAVE_MS = 240;
const MAX_DEPARTING_ROWS = 60;

interface PlacedRow {
  t: Torrent;
  start: number;
  departing: boolean;
}

interface RowPresenceOptions<Row extends PlacedRow> {
  rows: Ref<readonly Torrent[]>;
  visibleRows: Ref<Row[]>;
  version: () => number;
  storeSize: () => number;
  rowHeight: () => number;
  scrollEl: Ref<HTMLElement | null>;
  toDepartingRow: (t: Torrent, index: number, start: number) => Row;
}

/**
 * Animates rows that a sync poll adds to or removes from the list. Filter, search and sort
 * changes don't bump `version`, so they stay instant; keep it that way or every filter click fades.
 */
export function useRowPresence<Row extends PlacedRow>({
  rows,
  visibleRows,
  version,
  storeSize,
  rowHeight,
  scrollEl,
  toDepartingRow,
}: RowPresenceOptions<Row>) {
  const reducedMotion = usePreferredReducedMotion();
  const arriving = shallowRef<ReadonlySet<string>>(new Set());
  const departing = shallowRef<readonly Row[]>([]);
  let seenVersion = version();
  let seenStoreSize = storeSize();

  function isInView(start: number) {
    const el = scrollEl.value;
    if (!el) return false;
    return start + rowHeight() > el.scrollTop && start < el.scrollTop + el.clientHeight;
  }

  function markArrivals(hashes: string[]) {
    arriving.value = new Set([...arriving.value, ...hashes]);
    setTimeout(() => {
      const remaining = new Set(arriving.value);
      for (const hash of hashes) remaining.delete(hash);
      arriving.value = remaining;
    }, ROW_ENTER_MS);
  }

  function markDepartures(rowsLeaving: Row[]) {
    departing.value = [...departing.value, ...rowsLeaving];
    setTimeout(() => {
      departing.value = departing.value.filter((row) => !rowsLeaving.includes(row));
    }, ROW_LEAVE_MS);
  }

  watch(rows, (next, prev) => {
    const isSyncChange = version() !== seenVersion;
    const isInitialLoad = seenStoreSize === 0;
    seenVersion = version();
    seenStoreSize = storeSize();
    if (!isSyncChange || isInitialLoad || reducedMotion.value === 'reduce') return;

    const nextHashes = new Set(next.map((t) => t.hash));
    if (departing.value.some((row) => nextHashes.has(row.t.hash)))
      departing.value = departing.value.filter((row) => !nextHashes.has(row.t.hash));

    const prevHashes = new Set(prev.map((t) => t.hash));
    const arrivals = next.filter((t) => !prevHashes.has(t.hash)).map((t) => t.hash);
    if (arrivals.length) markArrivals(arrivals);

    const height = rowHeight();
    const departures: Row[] = [];
    prev.forEach((t, index) => {
      if (nextHashes.has(t.hash) || departures.length >= MAX_DEPARTING_ROWS) return;
      const start = index * height;
      if (isInView(start)) departures.push(toDepartingRow(t, index, start));
    });
    if (departures.length) markDepartures(departures);
  });

  // Rows keep their DOM order across renders: a node Vue moves loses its running transition and jumps
  // instead of sliding. Position comes from translateY and order from aria-rowindex, so DOM order is free.
  let domSlotByHash = new Map<string, number>();
  const renderedRows = computed<readonly Row[]>(() => {
    const liveHashes = new Set(visibleRows.value.map((row) => row.t.hash));
    const stillLeaving = departing.value.filter((row) => !liveHashes.has(row.t.hash));
    const merged = [...stillLeaving, ...visibleRows.value];
    const slotOf = (row: Row) => domSlotByHash.get(row.t.hash) ?? Number.MAX_SAFE_INTEGER;
    merged.sort((a, b) => slotOf(a) - slotOf(b));
    domSlotByHash = new Map(merged.map((row, slot) => [row.t.hash, slot]));
    return merged;
  });

  return {
    renderedRows,
    isSettling: computed(() => departing.value.length > 0),
    isArriving: (hash: string) => arriving.value.has(hash),
  };
}
