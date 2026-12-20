/**
 * Who is using this device. There is no login: the app tags every change with
 *   - a device ID (random, created once, kept in localStorage), and
 *   - the inspector's display name, typed on first launch and editable in Settings.
 * The server records both on each change (updated_by / updated_by_name), so
 * conflict screens and history can say who changed what, and from which device.
 */
import { useSyncExternalStore } from 'react';
import { uuid } from './db';

const DEVICE_KEY = 'inspections.client_id';
const NAME_KEY = 'inspections.user_name';
const MAX_NAME = 100;

const storage: Pick<Storage, 'getItem' | 'setItem'> =
  typeof localStorage !== 'undefined' ? localStorage : { getItem: () => null, setItem: () => {} };

export function getDeviceId(): string {
  let id = storage.getItem(DEVICE_KEY);
  if (!id) {
    id = `device-${uuid().slice(0, 8)}`;
    storage.setItem(DEVICE_KEY, id);
  }
  return id;
}

const listeners = new Set<() => void>();
let name = (storage.getItem(NAME_KEY) ?? '').trim();

export const getUserName = () => name;

export function setUserName(next: string): void {
  name = next.trim().slice(0, MAX_NAME);
  storage.setItem(NAME_KEY, name);
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useUserName(): string {
  return useSyncExternalStore(subscribe, getUserName);
}

/** "Asha · device 3f2a9c1e", "Asha", or the device alone; for "changed by" labels. */
export function describeAuthor(userName?: string, deviceId?: string): string {
  const dev = deviceId ? (deviceId === 'office' ? '' : `device ${deviceId.replace(/^device-/, '')}`) : '';
  return [userName?.trim(), dev].filter(Boolean).join(' · ') || 'another device';
}
