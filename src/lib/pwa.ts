/**
 * Installable app (PWA): service worker, "Install app" prompt and device notifications.
 */

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferred: InstallPromptEvent | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((fn) => fn());

/** Call once at start-up (before React) so the browser's install offer isn't missed. */
export function initPwa() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // keep it for our own "Install app" button
    deferred = e as InstallPromptEvent;
    notify();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    notify();
  });

  if ('serviceWorker' in navigator && import.meta.env.PROD) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch(() => {
        /* not fatal: the site still works in the browser */
      });
    });
  }
}

export function onInstallChange(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** Already running as the installed app? */
export const isInstalled = () =>
  window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

export const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/** The browser can show its own install dialog right now. */
export const canPromptInstall = () => deferred !== null;

export async function promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  if (!deferred) return 'unavailable';
  const e = deferred;
  deferred = null;
  await e.prompt();
  const { outcome } = await e.userChoice;
  notify();
  return outcome;
}

/* ---------- device notifications (while the app is open or minimised) ---------- */

export const notificationsSupported = () => 'Notification' in window;
export const notificationPermission = () => (notificationsSupported() ? Notification.permission : 'denied');

export async function askNotificationPermission() {
  if (!notificationsSupported()) return 'denied' as NotificationPermission;
  return Notification.requestPermission();
}

export async function showDeviceNotification(title: string, body: string, tag?: string) {
  if (notificationPermission() !== 'granted') return;
  const opts: NotificationOptions = { body, tag, icon: '/icon-192.png', badge: '/icon-192.png' };
  try {
    const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : undefined;
    if (reg) await reg.showNotification(title, opts);
    else new Notification(title, opts);
  } catch {
    /* some browsers block notifications in certain modes; the in-app card still shows */
  }
}
