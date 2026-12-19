/** The app's single sync engine, wired to the real DB and API. */
import { db, uuid } from '../db';
import { createApi } from './api';
import { SyncEngine } from './engine';

export const api = createApi();

const CLIENT_ID_KEY = 'inspections.client_id';

function getClientId(): string {
  let id = localStorage.getItem(CLIENT_ID_KEY);
  if (!id) {
    id = `device-${uuid().slice(0, 8)}`;
    localStorage.setItem(CLIENT_ID_KEY, id);
  }
  return id;
}

export const clientId = getClientId();
export const engine = new SyncEngine({ db, api, clientId });
