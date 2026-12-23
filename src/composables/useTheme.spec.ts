import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type ThemeModule = typeof import('./useTheme');

function customThemeStyle() {
  return document.head.querySelector<HTMLStyleElement>('style')!;
}

function serveCustomTheme(response: Response | Error) {
  const fetchMock = vi.fn(() =>
    response instanceof Error ? Promise.reject(response) : Promise.resolve(response),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const notFound = () =>
  new Response('Not Found', { status: 404, headers: { 'content-type': 'text/plain' } });

async function loadFreshModule(): Promise<ThemeModule> {
  vi.resetModules();
  return import('./useTheme');
}

beforeEach(() => {
  localStorage.clear();
  document.head.innerHTML = '<meta name="theme-color" content="#000000" />';
  document.documentElement.className = '';
  delete document.documentElement.dataset.theme;
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  serveCustomTheme(notFound());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('applyInitialTheme', () => {
  it('uses the Default theme in light mode when none is chosen', async () => {
    (await loadFreshModule()).applyInitialTheme();
    expect(document.documentElement.dataset.theme).toBe('default');
    expect(document.documentElement.classList.contains('dark')).toBe(false);
  });

  it('applies the stored theme and color scheme', async () => {
    localStorage.setItem('slake:themeId', 'gruvbox');
    localStorage.setItem('slake:theme', 'dark');
    (await loadFreshModule()).applyInitialTheme();
    expect(document.documentElement.dataset.theme).toBe('gruvbox');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
  });

  it('requests theme.css without applying it until it is the active theme', async () => {
    const fetchMock = serveCustomTheme(new Response(':root { --background: red; }'));
    (await loadFreshModule()).applyInitialTheme();
    expect(fetchMock).toHaveBeenCalledWith('theme.css', expect.anything());
    expect(customThemeStyle().media).toBe('not all');
  });

  it('switches to theme.css once it loads, and remembers it is there', async () => {
    serveCustomTheme(new Response(':root { --background: red; }'));
    const theme = await loadFreshModule();
    theme.applyInitialTheme();
    await vi.waitFor(() => expect(theme.customThemeAvailable.value).toBe(true));
    expect(customThemeStyle().textContent).toContain('--background: red');
    expect(localStorage.getItem('slake:customThemeSeen')).toBe('true');
  });

  it('uses theme.css even when qBittorrent serves it as plain text', async () => {
    serveCustomTheme(
      new Response(':root { --background: red; }', { headers: { 'content-type': 'text/plain' } }),
    );
    const theme = await loadFreshModule();
    theme.applyInitialTheme();
    await vi.waitFor(() => expect(theme.customThemeAvailable.value).toBe(true));
  });

  it('starts on theme.css when it was there last visit, avoiding a flash of the default', async () => {
    localStorage.setItem('slake:customThemeSeen', 'true');
    serveCustomTheme(new Response(':root { --background: red; }'));
    (await loadFreshModule()).applyInitialTheme();
    expect(document.documentElement.dataset.theme).toBe('custom');
    expect(customThemeStyle().media).toBe('all');
  });

  it.each([
    ['a 404', notFound()],
    [
      'an HTML fallback page',
      new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } }),
    ],
    ['a network error', new TypeError('Failed to fetch')],
  ])('forgets theme.css when the server answers with %s', async (_, response) => {
    localStorage.setItem('slake:customThemeSeen', 'true');
    serveCustomTheme(response);
    const theme = await loadFreshModule();
    theme.applyInitialTheme();
    await vi.waitFor(() => expect(theme.customThemeAvailable.value).toBe(false));
    expect(localStorage.getItem('slake:customThemeSeen')).toBe('false');
  });
});
