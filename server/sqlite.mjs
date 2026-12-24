// O banco D1 da Cloudflare, imitado sobre o SQLite do Node: só o que worker.mjs usa.
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const MIGRATIONS = path.join(path.dirname(fileURLToPath(import.meta.url)), 'migrations');

/** Aplica o que falta de server/migrations. Bancos de antes deste controle já têm as tabelas da primeira, menos `attempts`. */
function migrate(db) {
  const files = readdirSync(MIGRATIONS).filter((file) => file.endsWith('.sql')).sort();
  let done = db.prepare('PRAGMA user_version').get().user_version;
  if (done === 0 && db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'users'").get()) {
    db.exec('CREATE TABLE IF NOT EXISTS attempts (key TEXT PRIMARY KEY, first INTEGER NOT NULL, count INTEGER NOT NULL) WITHOUT ROWID');
    done = 1;
  }
  for (const file of files.slice(done)) {
    db.exec(`BEGIN; ${readFileSync(path.join(MIGRATIONS, file), 'utf8')}; PRAGMA user_version = ${++done}; COMMIT;`);
  }
}

/** Abre (ou cria) o banco na pasta; ':memory:' serve para testes. */
export function openDatabase(folder) {
  if (folder !== ':memory:') mkdirSync(folder, { recursive: true });
  const db = new DatabaseSync(folder === ':memory:' ? folder : path.join(folder, 'xadrez.db'));
  db.exec('PRAGMA journal_mode = WAL');
  migrate(db);

  const prepare = (sql, values = []) => {
    const all = () => {
      const statement = db.prepare(sql);
      return { results: statement.all(...values).map((row) => ({ ...row })) };
    };
    return { bind: (...next) => prepare(sql, next), all: async () => all(), run: async () => all(), first: async () => all().results[0] ?? null, now: all };
  };
  return {
    prepare: (sql) => prepare(sql),
    async batch(statements) {
      db.exec('BEGIN');
      try {
        const results = statements.map((statement) => statement.now());
        db.exec('COMMIT');
        return results;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
  };
}
