export const migrations = [
  { version: 1, sql: `
CREATE TABLE people (id TEXT PRIMARY KEY, name TEXT NOT NULL, aliases TEXT NOT NULL DEFAULT '[]', archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN(0,1)), version INTEGER NOT NULL DEFAULT 1);
CREATE TABLE profile (id TEXT PRIMARY KEY CHECK(id='local'), owner_id TEXT NOT NULL REFERENCES people(id), preferences TEXT NOT NULL);
CREATE TABLE groups (id TEXT PRIMARY KEY, name TEXT NOT NULL, archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN(0,1)), version INTEGER NOT NULL DEFAULT 1);
CREATE TABLE memberships (group_id TEXT NOT NULL REFERENCES groups(id), person_id TEXT NOT NULL REFERENCES people(id), active INTEGER NOT NULL CHECK(active IN(0,1)), PRIMARY KEY(group_id,person_id));
CREATE TABLE expenses (id TEXT PRIMARY KEY, description TEXT NOT NULL, date TEXT NOT NULL, amount_cents INTEGER NOT NULL CHECK(amount_cents>0 AND amount_cents<=1000000000000), payer_id TEXT NOT NULL REFERENCES people(id), group_id TEXT REFERENCES groups(id), category TEXT NOT NULL, note TEXT NOT NULL, method TEXT NOT NULL CHECK(method IN('manual','interpreted','imported')), source_text TEXT NOT NULL, parser_version TEXT NOT NULL, version INTEGER NOT NULL, cancelled INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE shares (expense_id TEXT NOT NULL REFERENCES expenses(id), person_id TEXT NOT NULL REFERENCES people(id), amount_cents INTEGER NOT NULL CHECK(amount_cents>=0 AND amount_cents<=1000000000000), PRIMARY KEY(expense_id,person_id));
CREATE TABLE settlements (id TEXT PRIMARY KEY, from_id TEXT NOT NULL REFERENCES people(id), to_id TEXT NOT NULL REFERENCES people(id), group_id TEXT REFERENCES groups(id), amount_cents INTEGER NOT NULL CHECK(amount_cents>0 AND amount_cents<=1000000000000), date TEXT NOT NULL, version INTEGER NOT NULL, cancelled INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, CHECK(from_id!=to_id));
CREATE TABLE audit (id TEXT PRIMARY KEY, entity_type TEXT NOT NULL, entity_id TEXT NOT NULL, action TEXT NOT NULL, actor_id TEXT NOT NULL REFERENCES people(id), version INTEGER NOT NULL, timestamp TEXT NOT NULL, data TEXT NOT NULL);
CREATE TABLE idempotency (key TEXT PRIMARY KEY, request TEXT NOT NULL, result TEXT NOT NULL);
CREATE INDEX expenses_period ON expenses(date,group_id,cancelled);
CREATE INDEX expenses_payer ON expenses(payer_id,date);
CREATE INDEX shares_person ON shares(person_id,expense_id);
CREATE INDEX settlements_context ON settlements(group_id,from_id,to_id,date);
CREATE INDEX audit_entity ON audit(entity_type,entity_id,timestamp);
` },
  { version: 2, sql: `
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE bank_connections (item_id TEXT PRIMARY KEY, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE bank_accounts (id TEXT PRIMARY KEY, item_id TEXT NOT NULL REFERENCES bank_connections(item_id), external_id TEXT NOT NULL, name TEXT NOT NULL, type TEXT NOT NULL, currency TEXT NOT NULL, UNIQUE(item_id,external_id));
CREATE TABLE bank_movements (id TEXT PRIMARY KEY, item_id TEXT NOT NULL REFERENCES bank_connections(item_id), account_id TEXT NOT NULL REFERENCES bank_accounts(id), external_id TEXT NOT NULL, date TEXT NOT NULL, description TEXT NOT NULL, amount_cents INTEGER NOT NULL CHECK(abs(amount_cents)<=1000000000000), currency TEXT NOT NULL, nature TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'review' CHECK(status IN('review','ignored','linked')), changed INTEGER NOT NULL DEFAULT 0, source_updated_at TEXT, UNIQUE(item_id,account_id,external_id));
CREATE TABLE movement_links (movement_id TEXT PRIMARY KEY REFERENCES bank_movements(id), expense_id TEXT NOT NULL UNIQUE REFERENCES expenses(id));
CREATE INDEX movements_period ON bank_movements(date,status,account_id);
` },
  { version: 3, sql: `ALTER TABLE bank_movements ADD COLUMN source_type TEXT NOT NULL DEFAULT ''; UPDATE bank_movements SET source_type=nature WHERE source_type='';` },
  { version: 4, sql: `
ALTER TABLE bank_accounts ADD COLUMN subtype TEXT;
ALTER TABLE bank_accounts ADD COLUMN default_person_id TEXT REFERENCES people(id);
ALTER TABLE bank_accounts ADD COLUMN payment_account_id TEXT REFERENCES bank_accounts(id);
ALTER TABLE expenses ADD COLUMN account_id TEXT REFERENCES bank_accounts(id);
ALTER TABLE bank_movements ADD COLUMN bill_id TEXT;
CREATE TABLE bank_bills (id TEXT PRIMARY KEY, item_id TEXT NOT NULL REFERENCES bank_connections(item_id), account_id TEXT NOT NULL REFERENCES bank_accounts(id), external_id TEXT NOT NULL, due_date TEXT NOT NULL, closing_date TEXT, total_amount_cents INTEGER NOT NULL CHECK(abs(total_amount_cents)<=1000000000000), currency TEXT NOT NULL, payment_account_id TEXT REFERENCES bank_accounts(id), UNIQUE(account_id,external_id));
UPDATE expenses SET account_id=(SELECT m.account_id FROM movement_links l JOIN bank_movements m ON m.id=l.movement_id WHERE l.expense_id=expenses.id) WHERE EXISTS(SELECT 1 FROM movement_links l WHERE l.expense_id=expenses.id);
CREATE INDEX expenses_account_period ON expenses(account_id,date,cancelled);
CREATE INDEX movements_account_period ON bank_movements(account_id,date,status);
CREATE INDEX movements_bill ON bank_movements(bill_id,account_id);
CREATE INDEX bills_account_due ON bank_bills(account_id,due_date);
` }
];
