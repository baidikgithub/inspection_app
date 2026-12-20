/** The app's single sync engine, wired to the real DB, API and device identity. */
import { db } from '../db';
import { getDeviceId, getUserName } from '../identity';
import { createApi } from './api';
import { SyncEngine } from './engine';

export const api = createApi();
export const clientId = getDeviceId();
export const engine = new SyncEngine({ db, api, clientId, getUserName });
