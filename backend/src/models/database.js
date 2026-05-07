const Database = require('better-sqlite3');
const path = require('path');

const db = new Database(path.join(__dirname, '../../data/linkedin.db'));

db.pragma('journal_mode = WAL');

db.exec(`
  CREATE TABLE IF NOT EXISTS leads (
    id TEXT PRIMARY KEY,
    name TEXT,
    headline TEXT,
    location TEXT,
    profile_url TEXT UNIQUE,
    company TEXT,
    about TEXT,
    campaign_id TEXT,
    status TEXT DEFAULT 'scraped',
    connection_status TEXT DEFAULT 'none',
    last_messaged_at TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (campaign_id) REFERENCES campaigns(id)
  );

  CREATE TABLE IF NOT EXISTS campaigns (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    search_url TEXT,
    connection_note TEXT,
    status TEXT DEFAULT 'paused',
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS message_sequences (
    id TEXT PRIMARY KEY,
    campaign_id TEXT NOT NULL,
    step_number INTEGER NOT NULL,
    message_template TEXT NOT NULL,
    delay_days INTEGER DEFAULT 1,
    FOREIGN KEY (campaign_id) REFERENCES campaigns(id)
  );

  CREATE TABLE IF NOT EXISTS message_log (
    id TEXT PRIMARY KEY,
    lead_id TEXT NOT NULL,
    sequence_id TEXT,
    step_number INTEGER,
    message_sent TEXT,
    sent_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (lead_id) REFERENCES leads(id),
    FOREIGN KEY (sequence_id) REFERENCES message_sequences(id)
  );

  CREATE TABLE IF NOT EXISTS activity_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    action_type TEXT NOT NULL,
    lead_id TEXT,
    details TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS daily_stats (
    date TEXT PRIMARY KEY,
    connections_sent INTEGER DEFAULT 0,
    messages_sent INTEGER DEFAULT 0,
    profiles_viewed INTEGER DEFAULT 0
  );
`);

module.exports = db;
