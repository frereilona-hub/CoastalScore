// Everything kept about an account. No password, card number, address searched or saved property.
import { reviewStore } from "./reviews.js";

const TABLES = [
  `CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL, terms_at INTEGER,
    customer TEXT UNIQUE, plan TEXT, status TEXT, period_end INTEGER, ending INTEGER NOT NULL DEFAULT 0)`,
  // What the person accepted when creating the account, and the start of the free trial.
  `CREATE TABLE IF NOT EXISTS signups (user_id TEXT PRIMARY KEY, terms_version TEXT NOT NULL, accepted_at INTEGER NOT NULL,
    newsletter INTEGER NOT NULL DEFAULT 0, newsletter_at INTEGER, trial_at INTEGER)`,
  `CREATE TABLE IF NOT EXISTS reviews (id TEXT NOT NULL UNIQUE, user_id TEXT PRIMARY KEY, stars INTEGER NOT NULL, text TEXT NOT NULL, name TEXT NOT NULL,
    role TEXT NOT NULL, status TEXT NOT NULL, reason TEXT, written_at INTEGER NOT NULL)`,
  "CREATE TABLE IF NOT EXISTS settings (name TEXT PRIMARY KEY, value TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS codes (email TEXT PRIMARY KEY, hash TEXT NOT NULL, tries INTEGER NOT NULL DEFAULT 0, expires_at INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at INTEGER NOT NULL)",
  "CREATE INDEX IF NOT EXISTS sessions_user ON sessions (user_id)",
  "CREATE TABLE IF NOT EXISTS tries (key TEXT PRIMARY KEY, count INTEGER NOT NULL, ends_at INTEGER NOT NULL)"
];
const USER = "SELECT users.*, signups.newsletter, signups.trial_at FROM users LEFT JOIN signups ON signups.user_id = users.id";
const prepared = new WeakSet();

export async function createDatabase(d1) {
  if (!prepared.has(d1)) {
    await d1.batch(TABLES.map((sql) => d1.prepare(sql)));
    prepared.add(d1);
  }
  const ask = (sql, ...values) => d1.prepare(sql).bind(...values);
  return {
    reviews: reviewStore(ask),
    setting: async (name) => (await ask("SELECT value FROM settings WHERE name = ?1", name).first())?.value ?? null,
    saveSetting: (name, value) => ask("INSERT OR REPLACE INTO settings (name, value) VALUES (?1, ?2)", name, value).run(),
    async countTry(key, now, period) {
      const row = await ask(`INSERT INTO tries (key, count, ends_at) VALUES (?1, 1, ?3) ON CONFLICT (key) DO UPDATE SET
        count = CASE WHEN ends_at <= ?2 THEN 1 ELSE count + 1 END, ends_at = CASE WHEN ends_at <= ?2 THEN ?3 ELSE ends_at END RETURNING count`, key, now, now + period).first();
      return row.count;
    },
    saveCode: (email, hash, expires) => ask("INSERT OR REPLACE INTO codes (email, hash, tries, expires_at) VALUES (?1, ?2, 0, ?3)", email, hash, expires).run(),
    /** The try is counted before the code is compared. */
    async checkCode(email, hash, most, now) {
      const row = await ask("UPDATE codes SET tries = tries + 1 WHERE email = ?1 AND tries < ?2 AND expires_at > ?3 RETURNING hash", email, most, now).first();
      return row?.hash === hash;
    },
    /** A code works once: only the first of two requests gets true. */
    useCode: async (email, hash) => Boolean(await ask("DELETE FROM codes WHERE email = ?1 AND hash = ?2 RETURNING email", email, hash).first()),
    userByEmail: (email) => ask(USER + " WHERE users.email = ?1", email).first(),
    async createUser(email, terms, now) {
      const id = crypto.randomUUID();
      await d1.batch([
        ask("INSERT INTO users (id, email, created_at) VALUES (?1, ?2, ?3)", id, email, now),
        ask("INSERT INTO signups (user_id, terms_version, accepted_at) VALUES (?1, ?2, ?3)", id, terms, now)
      ]);
      return id;
    },
    /** The date is the one of the last choice, yes or no: it is the proof of consent. */
    saveNewsletter: (id, on, now) => ask("UPDATE signups SET newsletter = ?2, newsletter_at = ?3 WHERE user_id = ?1 AND newsletter <> ?2", id, on ? 1 : 0, now).run(),
    startTrial: (id, now) => ask("UPDATE signups SET trial_at = ?2 WHERE user_id = ?1 AND trial_at IS NULL", id, now).run(),
    countUsers: async () => (await ask("SELECT count(*) AS total FROM users").first()).total,
    newsletter: async () => (await ask("SELECT users.email, signups.newsletter_at AS since FROM users JOIN signups ON signups.user_id = users.id WHERE signups.newsletter = 1 ORDER BY signups.newsletter_at").all()).results,
    user: (id) => ask(USER + " WHERE users.id = ?1", id).first(),
    saveSession: (hash, user, expires) => ask("INSERT INTO sessions (hash, user_id, expires_at) VALUES (?1, ?2, ?3)", hash, user, expires).run(),
    userOfSession: (hash, now) => ask(USER + " JOIN sessions ON sessions.user_id = users.id WHERE sessions.hash = ?1 AND sessions.expires_at > ?2", hash, now).first(),
    removeSession: (hash) => ask("DELETE FROM sessions WHERE hash = ?1", hash).run(),
    saveCustomer: (id, customer) => ask("UPDATE users SET customer = ?2 WHERE id = ?1", id, customer).run(),
    saveAcceptance: (id, now) => ask("UPDATE users SET terms_at = ?2 WHERE id = ?1", id, now).run(),
    saveSubscription: (customer, { plan, status, periodEnd, ending }) =>
      ask("UPDATE users SET plan = ?2, status = ?3, period_end = ?4, ending = ?5 WHERE customer = ?1", customer, plan, status, periodEnd, ending ? 1 : 0).run(),
    removeUser: (id, email) => d1.batch([ask("DELETE FROM sessions WHERE user_id = ?1", id), ask("DELETE FROM codes WHERE email = ?1", email), ask("DELETE FROM signups WHERE user_id = ?1", id), ask("DELETE FROM reviews WHERE user_id = ?1", id), ask("DELETE FROM users WHERE id = ?1", id)]),
    clean: (now) => d1.batch(["sessions", "codes"].map((table) => ask(`DELETE FROM ${table} WHERE expires_at <= ?1`, now)).concat(ask("DELETE FROM tries WHERE ends_at <= ?1", now)))
  };
}
