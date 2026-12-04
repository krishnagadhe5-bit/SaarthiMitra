-- SaarthiMitra Admin — database schema (SQLite via node:sqlite)
-- Every business table carries is_demo so seeded demonstration rows can never be
-- confused with (or mixed into) real platform data.

CREATE TABLE IF NOT EXISTS staff (
  id              INTEGER PRIMARY KEY,
  email           TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name            TEXT NOT NULL,
  role            TEXT NOT NULL,
  password_hash   TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','disabled')),
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until    TEXT,
  last_login_at   TEXT,
  must_change_password INTEGER NOT NULL DEFAULT 0,
  password_changed_at TEXT,
  created_at      TEXT NOT NULL,
  is_demo         INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS sessions (
  id_hash      TEXT PRIMARY KEY,           -- sha256 of the cookie token; the raw token is never stored
  staff_id     INTEGER NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  remember     INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  expires_at   TEXT NOT NULL,
  ip           TEXT,
  user_agent   TEXT
);
CREATE INDEX IF NOT EXISTS idx_sessions_staff ON sessions(staff_id);

CREATE TABLE IF NOT EXISTS login_history (
  id         INTEGER PRIMARY KEY,
  staff_id   INTEGER REFERENCES staff(id) ON DELETE SET NULL,
  email      TEXT NOT NULL,
  success    INTEGER NOT NULL,
  reason     TEXT,
  ip         TEXT,
  user_agent TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS password_resets (
  token_hash TEXT PRIMARY KEY,
  staff_id   INTEGER NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at    TEXT
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id          INTEGER PRIMARY KEY,
  staff_id    INTEGER REFERENCES staff(id) ON DELETE SET NULL,
  action      TEXT NOT NULL,
  entity_type TEXT,
  entity_id   TEXT,
  summary     TEXT NOT NULL,
  details     TEXT,
  ip          TEXT,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at);

CREATE TABLE IF NOT EXISTS service_categories (
  id           TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  description  TEXT NOT NULL,
  is_emergency INTEGER NOT NULL DEFAULT 0,
  active       INTEGER NOT NULL DEFAULT 1,
  sort_order   INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS users (
  id             INTEGER PRIMARY KEY,
  name           TEXT NOT NULL,
  email          TEXT,
  phone          TEXT NOT NULL,
  city           TEXT,
  vehicle_type   TEXT,
  vehicle_number TEXT,
  vehicle_model  TEXT,
  status         TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
  blocked        INTEGER NOT NULL DEFAULT 0,
  block_reason   TEXT,
  registered_at  TEXT NOT NULL,
  last_active_at TEXT,
  is_demo        INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_users_registered ON users(registered_at);

CREATE TABLE IF NOT EXISTS mechanics (
  id                  INTEGER PRIMARY KEY,
  name                TEXT NOT NULL,
  email               TEXT,
  phone               TEXT NOT NULL,
  business_name       TEXT,
  city                TEXT NOT NULL,
  area                TEXT,
  service_radius_km   INTEGER NOT NULL DEFAULT 10,
  lat                 REAL,
  lng                 REAL,
  experience_years    INTEGER,
  verification_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (verification_status IN ('pending','under_review','verified','rejected','suspended')),
  status_reason       TEXT,
  availability        TEXT NOT NULL DEFAULT 'offline' CHECK (availability IN ('online','offline')),
  location_sharing    INTEGER NOT NULL DEFAULT 0,
  live_lat            REAL,         -- last position reported by the mechanic app (only when sharing)
  live_lng            REAL,
  location_updated_at TEXT,         -- when live_lat/live_lng were reported
  applied_at          TEXT NOT NULL,
  verified_at         TEXT,
  is_demo             INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_mech_status ON mechanics(verification_status);

CREATE TABLE IF NOT EXISTS mechanic_categories (
  mechanic_id INTEGER NOT NULL REFERENCES mechanics(id) ON DELETE CASCADE,
  category_id TEXT NOT NULL REFERENCES service_categories(id),
  PRIMARY KEY (mechanic_id, category_id)
);

CREATE TABLE IF NOT EXISTS mechanic_documents (
  id          INTEGER PRIMARY KEY,
  mechanic_id INTEGER NOT NULL REFERENCES mechanics(id) ON DELETE CASCADE,
  doc_type    TEXT NOT NULL,
  file_name   TEXT NOT NULL,
  file_path   TEXT,               -- NULL when only metadata exists (e.g. demo rows)
  mime_type   TEXT,
  uploaded_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS mechanic_status_history (
  id          INTEGER PRIMARY KEY,
  mechanic_id INTEGER NOT NULL REFERENCES mechanics(id) ON DELETE CASCADE,
  from_status TEXT,
  to_status   TEXT NOT NULL,
  reason      TEXT,
  staff_id    INTEGER REFERENCES staff(id) ON DELETE SET NULL,
  created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS requests (
  id             TEXT PRIMARY KEY,           -- e.g. SM-R-000123
  user_id        INTEGER NOT NULL REFERENCES users(id),
  category_id    TEXT NOT NULL REFERENCES service_categories(id),
  vehicle_type   TEXT,
  vehicle_number TEXT,
  vehicle_model  TEXT,
  description    TEXT,
  address        TEXT,
  city           TEXT,
  lat            REAL,
  lng            REAL,
  mechanic_id    INTEGER REFERENCES mechanics(id),
  status         TEXT NOT NULL DEFAULT 'pending' CHECK (status IN
    ('pending','accepted','mechanic_assigned','on_the_way','arrived','in_progress','completed','cancelled')),
  priority       TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('normal','high','emergency')),
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL,
  completed_at   TEXT,
  cancelled_at   TEXT,
  cancel_reason  TEXT,
  cancelled_by   TEXT,
  is_demo        INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_req_status ON requests(status);
CREATE INDEX IF NOT EXISTS idx_req_created ON requests(created_at);
CREATE INDEX IF NOT EXISTS idx_req_user ON requests(user_id);
CREATE INDEX IF NOT EXISTS idx_req_mech ON requests(mechanic_id);

CREATE TABLE IF NOT EXISTS request_events (
  id         INTEGER PRIMARY KEY,
  request_id TEXT NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
  status     TEXT NOT NULL,
  note       TEXT,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('customer','mechanic','staff','system')),
  actor_id   INTEGER,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_req_events ON request_events(request_id);

CREATE TABLE IF NOT EXISTS reviews (
  id          INTEGER PRIMARY KEY,
  request_id  TEXT REFERENCES requests(id) ON DELETE SET NULL,
  user_id     INTEGER REFERENCES users(id),
  mechanic_id INTEGER NOT NULL REFERENCES mechanics(id),
  rating      INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment     TEXT,
  flagged     INTEGER NOT NULL DEFAULT 0,
  flag_reason TEXT,
  flagged_by  INTEGER REFERENCES staff(id) ON DELETE SET NULL,
  flagged_at  TEXT,
  created_at  TEXT NOT NULL,
  is_demo     INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_reviews_mech ON reviews(mechanic_id);

-- ---------------- Phase 2 ----------------

CREATE TABLE IF NOT EXISTS support_tickets (
  id            TEXT PRIMARY KEY,           -- e.g. SM-T-000123
  type          TEXT NOT NULL CHECK (type IN ('complaint','support')),
  category      TEXT NOT NULL,
  subject       TEXT NOT NULL,
  description   TEXT NOT NULL,
  user_id       INTEGER NOT NULL REFERENCES users(id),
  request_id    TEXT REFERENCES requests(id) ON DELETE SET NULL,
  mechanic_id   INTEGER REFERENCES mechanics(id) ON DELETE SET NULL,
  status        TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','waiting','resolved','closed')),
  priority      TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low','normal','high','urgent')),
  channel       TEXT NOT NULL DEFAULT 'app' CHECK (channel IN ('app','phone','email','staff')),
  assigned_to   INTEGER REFERENCES staff(id) ON DELETE SET NULL,
  created_by    INTEGER REFERENCES staff(id) ON DELETE SET NULL,
  resolution    TEXT,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL,
  resolved_at   TEXT,
  is_demo       INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_tickets_status ON support_tickets(type, status);
CREATE INDEX IF NOT EXISTS idx_tickets_user ON support_tickets(user_id);

CREATE TABLE IF NOT EXISTS ticket_activity (
  id         INTEGER PRIMARY KEY,
  ticket_id  TEXT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL CHECK (kind IN ('note','status','assignment','created')),
  body       TEXT,
  staff_id   INTEGER REFERENCES staff(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ticket_activity ON ticket_activity(ticket_id);

-- Notifications are written to an outbox. Delivery happens only when a push/SMS
-- provider is connected; until then recipients stay 'awaiting_provider'.
CREATE TABLE IF NOT EXISTS notifications (
  id              INTEGER PRIMARY KEY,
  kind            TEXT NOT NULL CHECK (kind IN ('service','emergency','general')),
  title           TEXT NOT NULL,
  body            TEXT NOT NULL,
  audience_type   TEXT NOT NULL,
  audience_label  TEXT NOT NULL,
  audience_filter TEXT,
  recipient_count INTEGER NOT NULL,
  created_by      INTEGER REFERENCES staff(id) ON DELETE SET NULL,
  created_at      TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS notification_recipients (
  notification_id INTEGER NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
  recipient_type  TEXT NOT NULL CHECK (recipient_type IN ('user','mechanic')),
  recipient_id    INTEGER NOT NULL,
  status          TEXT NOT NULL DEFAULT 'awaiting_provider' CHECK (status IN ('awaiting_provider','sent','delivered','failed')),
  updated_at      TEXT NOT NULL,
  PRIMARY KEY (notification_id, recipient_type, recipient_id)
);

-- ============================ Phase 3 ============================

-- Platform settings (key/value). Values are validated by routes/settings.js.
CREATE TABLE IF NOT EXISTS settings (
  key        TEXT PRIMARY KEY,
  value      TEXT,
  updated_by INTEGER REFERENCES staff(id) ON DELETE SET NULL,
  updated_at TEXT NOT NULL
);

-- API keys for systems that push data in (e.g. the AI assistant). Only a hash is stored.
CREATE TABLE IF NOT EXISTS integration_keys (
  id           INTEGER PRIMARY KEY,
  name         TEXT NOT NULL,
  scope        TEXT NOT NULL CHECK (scope IN ('ai.ingest')),
  prefix       TEXT NOT NULL,
  key_hash     TEXT NOT NULL UNIQUE,
  created_by   INTEGER REFERENCES staff(id) ON DELETE SET NULL,
  created_at   TEXT NOT NULL,
  last_used_at TEXT,
  revoked_at   TEXT
);

-- Finance. Amounts are integer paise. Nothing here is generated: every row is
-- recorded by staff (or, later, written by a payment-provider integration).
CREATE TABLE IF NOT EXISTS transactions (
  id               TEXT PRIMARY KEY,
  request_id       TEXT NOT NULL REFERENCES requests(id),
  user_id          INTEGER NOT NULL REFERENCES users(id),
  mechanic_id      INTEGER NOT NULL REFERENCES mechanics(id),
  amount_paise     INTEGER NOT NULL CHECK (amount_paise > 0),
  method           TEXT NOT NULL CHECK (method IN ('cash','upi','card','bank_transfer','other')),
  collected_by     TEXT NOT NULL CHECK (collected_by IN ('platform','mechanic')),
  status           TEXT NOT NULL CHECK (status IN ('success','failed','refunded')),
  reference        TEXT,
  commission_bp    INTEGER NOT NULL,
  commission_paise INTEGER NOT NULL,
  received_at      TEXT NOT NULL,
  note             TEXT,
  failure_reason   TEXT,
  refund_reason    TEXT,
  refunded_at      TEXT,
  refunded_by      INTEGER REFERENCES staff(id) ON DELETE SET NULL,
  recorded_by      INTEGER REFERENCES staff(id) ON DELETE SET NULL,
  recorded_at      TEXT NOT NULL,
  is_demo          INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_tx_request ON transactions(request_id);
CREATE INDEX IF NOT EXISTS idx_tx_mechanic ON transactions(mechanic_id);
CREATE INDEX IF NOT EXISTS idx_tx_received ON transactions(received_at);

-- Settlements between the platform and a mechanic, in either direction.
CREATE TABLE IF NOT EXISTS payouts (
  id           TEXT PRIMARY KEY,
  mechanic_id  INTEGER NOT NULL REFERENCES mechanics(id),
  direction    TEXT NOT NULL CHECK (direction IN ('to_mechanic','from_mechanic')),
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  method       TEXT NOT NULL CHECK (method IN ('cash','upi','bank_transfer','other')),
  reference    TEXT,
  note         TEXT,
  paid_at      TEXT NOT NULL,
  status       TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('completed','void')),
  void_reason  TEXT,
  recorded_by  INTEGER REFERENCES staff(id) ON DELETE SET NULL,
  recorded_at  TEXT NOT NULL,
  is_demo      INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_payouts_mechanic ON payouts(mechanic_id);

-- AI assistant conversation summaries, pushed in through /api/integrations/ai.
-- Only metadata and the opening question are kept, never the full transcript.
CREATE TABLE IF NOT EXISTS ai_conversations (
  id             TEXT PRIMARY KEY,
  user_id        INTEGER REFERENCES users(id) ON DELETE SET NULL,
  language       TEXT NOT NULL,
  channel        TEXT NOT NULL DEFAULT 'app',
  topic          TEXT,
  first_question TEXT,
  message_count  INTEGER NOT NULL DEFAULT 0,
  outcome        TEXT NOT NULL CHECK (outcome IN ('answered','unresolved','escalated','failed')),
  started_at     TEXT NOT NULL,
  ended_at       TEXT,
  received_at    TEXT NOT NULL,
  source_key_id  INTEGER REFERENCES integration_keys(id) ON DELETE SET NULL,
  is_demo        INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_ai_started ON ai_conversations(started_at);

-- Knowledge base. The working copy (title/body) is edited; the live copy
-- (published_*) changes only when an article is approved.
CREATE TABLE IF NOT EXISTS kb_articles (
  id                INTEGER PRIMARY KEY,
  category          TEXT NOT NULL CHECK (category IN ('faq','troubleshooting','safety','service_info')),
  language          TEXT NOT NULL CHECK (language IN ('en','hi','mr')),
  safety_critical   INTEGER NOT NULL DEFAULT 0,
  title             TEXT NOT NULL,
  body              TEXT NOT NULL,
  status            TEXT NOT NULL CHECK (status IN ('draft','in_review','published','archived')),
  version           INTEGER NOT NULL DEFAULT 1,
  last_edited_by    INTEGER REFERENCES staff(id) ON DELETE SET NULL,
  submitted_by      INTEGER REFERENCES staff(id) ON DELETE SET NULL,
  submitted_at      TEXT,
  review_note       TEXT,
  published_title   TEXT,
  published_body    TEXT,
  published_version INTEGER,
  published_at      TEXT,
  published_by      INTEGER REFERENCES staff(id) ON DELETE SET NULL,
  created_by        INTEGER REFERENCES staff(id) ON DELETE SET NULL,
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL,
  is_demo           INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS kb_revisions (
  id         INTEGER PRIMARY KEY,
  article_id INTEGER NOT NULL REFERENCES kb_articles(id) ON DELETE CASCADE,
  version    INTEGER NOT NULL,
  title      TEXT NOT NULL,
  body       TEXT NOT NULL,
  event      TEXT NOT NULL,
  note       TEXT,
  staff_id   INTEGER REFERENCES staff(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_kb_rev ON kb_revisions(article_id);

-- ============================ Mobile app API (/api/v1) ============================
-- Accounts and state for the truck driver app and the mechanic app. Rows created
-- through these tables are real platform data (is_demo = 0 on the business tables).

-- One-time passwords. Only a hash is stored. `payload` holds a pending driver registration.
CREATE TABLE IF NOT EXISTS app_otps (
  id         INTEGER PRIMARY KEY,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('driver','mechanic')),
  phone      TEXT NOT NULL,              -- 10 digits
  purpose    TEXT NOT NULL,
  code_hash  TEXT NOT NULL,
  payload    TEXT,
  attempts   INTEGER NOT NULL DEFAULT 0,
  sent_at    TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  verified_at TEXT,
  UNIQUE (actor_type, phone)
);

-- App sign-in sessions. Only token hashes are stored.
CREATE TABLE IF NOT EXISTS app_sessions (
  id                 INTEGER PRIMARY KEY,
  actor_type         TEXT NOT NULL CHECK (actor_type IN ('driver','mechanic')),
  actor_id           INTEGER NOT NULL,
  access_hash        TEXT NOT NULL UNIQUE,
  access_expires_at  TEXT NOT NULL,
  refresh_hash       TEXT UNIQUE,
  refresh_expires_at TEXT,
  created_at         TEXT NOT NULL,
  last_used_at       TEXT
);
CREATE INDEX IF NOT EXISTS idx_app_sessions_actor ON app_sessions(actor_type, actor_id);

-- Driver details the app keeps beyond the columns of `users` (licence, language, consent...), as JSON.
CREATE TABLE IF NOT EXISTS driver_profiles (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  data    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS driver_trucks (
  id         TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reg_number TEXT NOT NULL,
  is_primary INTEGER NOT NULL DEFAULT 0,
  data       TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (user_id, reg_number)
);

-- A mechanic's app account. The onboarding form is kept as JSON; the `mechanics` row that
-- staff see is created when the mechanic submits the registration for verification.
CREATE TABLE IF NOT EXISTS mechanic_accounts (
  id           INTEGER PRIMARY KEY,
  mobile       TEXT NOT NULL UNIQUE,     -- 10 digits
  data         TEXT NOT NULL,
  progress     INTEGER NOT NULL DEFAULT 1,
  mechanic_id  INTEGER UNIQUE REFERENCES mechanics(id) ON DELETE SET NULL,
  created_at   TEXT NOT NULL,
  submitted_at TEXT
);

-- What the apps know about a request beyond the columns of `requests`.
CREATE TABLE IF NOT EXISTS request_app (
  request_id          TEXT PRIMARY KEY REFERENCES requests(id) ON DELETE CASCADE,
  user_id             INTEGER NOT NULL,
  client_request_id   TEXT NOT NULL,
  type                TEXT NOT NULL CHECK (type IN ('BREAKDOWN','MECHANIC','TYRE')),
  category            TEXT NOT NULL,     -- the driver app's category code, e.g. ENGINE (TYRE for tyre requests)
  tyre                TEXT,              -- JSON: what a tyre request asked for
  truck               TEXT,              -- JSON snapshot of the truck at request time
  location            TEXT,              -- JSON: accuracy, state, source
  job_status          TEXT,              -- the mechanic app's finer-grained step
  timeline            TEXT NOT NULL DEFAULT '[]',
  needed_parts        TEXT,
  completion          TEXT,
  invoice_number      TEXT,
  invoice_at          TEXT,
  driver_confirmed_at TEXT,
  UNIQUE (user_id, client_request_id)
);

-- Photos attached to a request (by the driver) or to its completion report (by the mechanic).
CREATE TABLE IF NOT EXISTS request_media (
  id          TEXT PRIMARY KEY,          -- random; also the capability used in the media URL
  request_id  TEXT NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL CHECK (kind IN ('request','completion')),
  file_path   TEXT NOT NULL,
  mime_type   TEXT NOT NULL,
  description TEXT,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_request_media ON request_media(request_id);

-- In-app notifications shown inside the driver and mechanic apps.
CREATE TABLE IF NOT EXISTS app_notifications (
  id         INTEGER PRIMARY KEY,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('driver','mechanic')),
  actor_id   INTEGER NOT NULL,
  kind       TEXT NOT NULL,
  title      TEXT NOT NULL,
  body       TEXT NOT NULL,
  request_id TEXT,
  is_read    INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_app_notifications ON app_notifications(actor_type, actor_id, created_at);

-- Private files an app user uploaded about themselves (profile photo, licence, truck papers).
-- Served only to the signed-in owner.
CREATE TABLE IF NOT EXISTS app_files (
  id         TEXT PRIMARY KEY,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('driver','mechanic')),
  actor_id   INTEGER NOT NULL,
  file_path  TEXT NOT NULL,
  mime_type  TEXT NOT NULL,
  created_at TEXT NOT NULL
);
