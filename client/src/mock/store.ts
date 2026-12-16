import { SEED_VERSION, createSeed } from './seed';
import type { MockDb } from './types';

const KEY = 'kanbot.mock.db';
/** Re-create the demo data after this long so dates (due, sprint windows) stay realistic. */
const MAX_AGE_MS = 5 * 24 * 60 * 60 * 1000;

let db: MockDb | null = null;

function isFresh(candidate: MockDb): boolean {
  if (candidate.version !== SEED_VERSION) return false;
  const age = Date.now() - new Date(candidate.seededAt).getTime();
  return Number.isFinite(age) && age < MAX_AGE_MS;
}

function load(): MockDb {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as MockDb;
      if (isFresh(parsed)) return parsed;
    }
  } catch {
    /* corrupted or blocked storage: start over */
  }
  const fresh = createSeed();
  persist(fresh);
  return fresh;
}

function persist(data: MockDb): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
  } catch {
    /* storage blocked: the demo keeps working until the page reloads */
  }
}

/** The in-memory database (loaded from localStorage on first use). */
export function getDb(): MockDb {
  db ??= load();
  return db;
}

/** Call after every mutation so changes survive a page reload. */
export function save(): void {
  if (db) persist(db);
}

/** Throw the demo data away and rebuild it from the seed. */
export function resetDb(): void {
  db = createSeed();
  persist(db);
}
