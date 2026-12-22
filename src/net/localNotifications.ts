import { Capacitor, registerPlugin } from '@capacitor/core';

export interface LocalNotificationStatus {
  readonly supported: boolean;
  readonly granted: boolean;
  readonly permission: string;
  readonly systemEnabled: boolean;
}

export interface AndroidReminderSpec {
  readonly id: number;
  readonly triggerAtMs: number;
  readonly title: string;
  readonly body: string;
}

interface FrontierNotificationsNativePlugin {
  getStatus(): Promise<LocalNotificationStatus>;
  requestPermission(): Promise<{ granted: boolean }>;
  scheduleReminders(options: {
    reminders: readonly AndroidReminderSpec[];
  }): Promise<{ scheduled: number }>;
  cancelAll(): Promise<void>;
}

let cachedPlugin: FrontierNotificationsNativePlugin | null = null;

export function isAndroidLocalNotificationsSupported(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

function getPlugin(): FrontierNotificationsNativePlugin | null {
  if (!isAndroidLocalNotificationsSupported()) return null;
  if (!cachedPlugin) {
    cachedPlugin = registerPlugin<FrontierNotificationsNativePlugin>('FrontierNotifications');
  }
  return cachedPlugin;
}

export async function getNotificationStatus(): Promise<{
  supported: boolean;
  granted: boolean;
  permission: string;
  systemEnabled: boolean;
}> {
  const plugin = getPlugin();
  if (!plugin) {
    return {
      supported: false,
      granted: false,
      permission: 'unsupported',
      systemEnabled: false,
    };
  }
  try {
    const status = await plugin.getStatus();
    return {
      supported: status?.supported === true,
      granted: status?.granted === true,
      permission: typeof status?.permission === 'string' ? status.permission : 'prompt',
      systemEnabled: status?.systemEnabled === true,
    };
  } catch {
    return {
      supported: true,
      granted: false,
      permission: 'denied',
      systemEnabled: false,
    };
  }
}

export async function requestNotificationPermission(): Promise<boolean> {
  const plugin = getPlugin();
  if (!plugin) return false;
  try {
    const res = await plugin.requestPermission();
    return res?.granted === true;
  } catch {
    return false;
  }
}

export async function scheduleAndroidReminders(
  reminders: readonly { id: number; triggerAtMs: number; title: string; body: string }[],
): Promise<number> {
  const plugin = getPlugin();
  if (!plugin) return 0;
  try {
    const res = await plugin.scheduleReminders({ reminders });
    return typeof res?.scheduled === 'number' && Number.isFinite(res.scheduled)
      ? res.scheduled
      : 0;
  } catch {
    return 0;
  }
}

export async function cancelAndroidReminders(): Promise<void> {
  const plugin = getPlugin();
  if (!plugin) return;
  try {
    await plugin.cancelAll();
  } catch {
    // Ignore cancellation failures gracefully
  }
}
