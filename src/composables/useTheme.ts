import { computed, ref, watchEffect } from 'vue';
import { usePreferredDark } from '@vueuse/core';
import { COLOR_SCHEME_KEY, THEME_KEY, useUiStore, type ColorScheme } from '@/stores/ui';
import {
  BUILT_IN_THEMES,
  CUSTOM_THEME_FILE,
  isThemePreference,
  resolveTheme,
} from '@/themes/themes';

const CUSTOM_THEME_SEEN_KEY = 'slake:customThemeSeen';

/** Starts from the last visit's answer so a custom theme doesn't flash the default on load. */
export const customThemeAvailable = ref(localStorage.getItem(CUSTOM_THEME_SEEN_KEY) === 'true');

let customThemeStyle: HTMLStyleElement | null = null;

function isDark(colorScheme: ColorScheme, systemDark: boolean): boolean {
  return colorScheme === 'dark' || (colorScheme === 'system' && systemDark);
}

function rememberCustomThemeAvailability(available: boolean) {
  customThemeAvailable.value = available;
  localStorage.setItem(CUSTOM_THEME_SEEN_KEY, String(available));
}

async function fetchCustomThemeCss(): Promise<string | null> {
  try {
    const response = await fetch(CUSTOM_THEME_FILE, { cache: 'no-cache' });
    const contentType = response.headers.get('content-type') ?? '';
    if (!response.ok || contentType.includes('text/html')) return null;
    return await response.text();
  } catch {
    return null;
  }
}

/**
 * theme.css is optional and sits next to index.html. Fetched rather than <link>ed because
 * qBittorrent answers a missing file with a text/plain 404 (and may serve a real one as
 * text/plain), which a stylesheet link reports as a nosniff MIME error.
 */
async function loadCustomThemeStylesheet() {
  if (customThemeStyle) return;
  customThemeStyle = document.createElement('style');
  customThemeStyle.media = 'not all';
  document.head.append(customThemeStyle);
  const css = await fetchCustomThemeCss();
  if (css !== null) customThemeStyle.textContent = css;
  rememberCustomThemeAvailability(css !== null);
}

let colorCanvas: CanvasRenderingContext2D | null | undefined;

/** Window chrome ignores theme-color values it can't parse (oklch, color-mix), so resolve to hex. */
function toHexColor(cssColor: string): string {
  colorCanvas ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  if (!colorCanvas) return cssColor;
  colorCanvas.clearRect(0, 0, 1, 1);
  colorCanvas.fillStyle = cssColor;
  colorCanvas.fillRect(0, 0, 1, 1);
  const [red, green, blue] = colorCanvas.getImageData(0, 0, 1, 1).data;
  return `#${[red, green, blue].map((channel) => channel!.toString(16).padStart(2, '0')).join('')}`;
}

/** index.html ships per-color-scheme fallbacks; once the theme is known, one unconditional tag wins. */
function setWindowChromeColor(color: string) {
  const [themeColorMeta, ...staticFallbacks] = document.querySelectorAll<HTMLMetaElement>(
    'meta[name="theme-color"]',
  );
  if (!themeColorMeta) return;
  for (const fallback of staticFallbacks) fallback.remove();
  themeColorMeta.removeAttribute('media');
  themeColorMeta.content = color;
}

function applyTheme(colorScheme: ColorScheme, themePreference: unknown, systemDark: boolean) {
  const root = document.documentElement;
  const theme = resolveTheme(themePreference, customThemeAvailable.value);
  root.classList.toggle('dark', isDark(colorScheme, systemDark));
  root.dataset.theme = theme;
  if (customThemeStyle) customThemeStyle.media = theme === 'custom' ? 'all' : 'not all';
  const background = getComputedStyle(root).getPropertyValue('--background').trim();
  if (background) setWindowChromeColor(toHexColor(background));
}

/**
 * Runs before mount, without Pinia, so the first paint has the right theme.
 * No inline <script> in index.html: qBittorrent's CSP may block it.
 */
export function applyInitialTheme() {
  void loadCustomThemeStylesheet();
  applyTheme(
    (localStorage.getItem(COLOR_SCHEME_KEY) as ColorScheme | null) ?? 'system',
    localStorage.getItem(THEME_KEY),
    window.matchMedia('(prefers-color-scheme: dark)').matches,
  );
}

/** Keeps the page in sync with the theme and color scheme preferences and the OS setting. */
export function useTheme() {
  const ui = useUiStore();
  const systemDark = usePreferredDark();
  watchEffect(() => applyTheme(ui.colorScheme, ui.theme, systemDark.value));
}

/** The theme choices for pickers; the selection shows what 'auto' resolved to. */
export function useThemeChoice() {
  const ui = useUiStore();
  const options = computed(() => [
    ...BUILT_IN_THEMES,
    ...(customThemeAvailable.value ? [{ id: 'custom' as const, label: 'Custom (theme.css)' }] : []),
  ]);
  const selected = computed<string>({
    get: () => resolveTheme(ui.theme, customThemeAvailable.value),
    set: (id) => {
      if (isThemePreference(id)) ui.theme = id;
    },
  });
  return { options, selected };
}
