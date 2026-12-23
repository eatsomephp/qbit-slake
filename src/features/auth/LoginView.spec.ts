import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { createMemoryHistory, createRouter, type Router } from 'vue-router';

const qbit = vi.hoisted(() => ({ getVersion: vi.fn(), getWebApiVersion: vi.fn(), login: vi.fn() }));
vi.mock('@/services/qbit', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  default: qbit,
}));

const { default: LoginView } = await import('./LoginView.vue');
const { QbtHttpError } = await import('@/services/qbit');
const { useAppStore } = await import('@/stores/app');

let wrapper: VueWrapper | null = null;
let router: Router;

async function mountLogin() {
  router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', name: 'home', component: { template: '<div />' } },
      { path: '/login', name: 'login', component: LoginView },
    ],
  });
  await router.push({ name: 'login', query: { redirect: '/' } });
  wrapper = mount(LoginView, { global: { plugins: [router] } });
  await flushPromises();
}

const alert = () => wrapper!.find('[role=alert]');

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetAllMocks();
  setActivePinia(createPinia());
  qbit.getVersion.mockResolvedValue('5.1.0');
  qbit.getWebApiVersion.mockResolvedValue('2.12.0');
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  vi.useRealTimers();
});

describe('LoginView', () => {
  it('keeps retrying while qBittorrent is unreachable, then resumes the existing session', async () => {
    qbit.getVersion.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await mountLogin();
    expect(alert().text()).toContain("Can't reach qBittorrent");

    await vi.advanceTimersByTimeAsync(3_000);
    await flushPromises();

    expect(useAppStore().auth).toBe('authenticated');
    expect(router.currentRoute.value.name).toBe('home');
  });

  it('shows the sign-in form without an error once qBittorrent says the session is gone', async () => {
    qbit.getVersion.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await mountLogin();
    qbit.getVersion.mockRejectedValue(new QbtHttpError(403, 'Forbidden'));

    await vi.advanceTimersByTimeAsync(3_000);
    await flushPromises();

    expect(useAppStore().auth).toBe('unauthenticated');
    expect(alert().exists()).toBe(false);
    expect(router.currentRoute.value.name).toBe('login');
  });

  it('does not probe the session again when the guard already found it signed out', async () => {
    useAppStore().auth = 'unauthenticated';
    await mountLogin();
    expect(qbit.getVersion).not.toHaveBeenCalled();
  });
});
