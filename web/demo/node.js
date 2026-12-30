// What the server code needs from Node, for the demo that runs inside a browser tab. Nothing here is used by the real app.
import initSqlJs from 'sql.js/dist/sql-wasm-browser.js';
import wasm from 'sql.js/dist/sql-wasm-browser.wasm?url';
const SQL = await initSqlJs({ locateFile: () => wasm });

// The part of node:sqlite that lib/db.js uses
export class DatabaseSync {
  #db = new SQL.Database(); isTransaction = false;
  exec(sql) {
    this.#db.exec(sql);
    if (/^\s*BEGIN/i.test(sql)) this.isTransaction = true; else if (/^\s*(COMMIT|ROLLBACK)/i.test(sql)) this.isTransaction = false;
  }
  prepare(sql) {
    const db = this.#db, st = db.prepare(sql);
    const rows = (args, most) => { const out = []; try { st.bind(args); while (out.length < most && st.step()) out.push(st.getAsObject()); } finally { st.reset(); } return out; };
    return { all: (...a) => rows(a, Infinity), get: (...a) => rows(a, 1)[0], run: (...a) => { rows(a, Infinity); return { changes: db.getRowsModified(), lastInsertRowid: db.exec('SELECT last_insert_rowid()')[0].values[0][0] }; } };
  }
}
export const randomBytes = (n) => { const b = crypto.getRandomValues(new Uint8Array(n)); return { toString: () => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('') }; };
export const scryptSync = () => ({ toString: () => '' }); // the demo has no real passwords
const none = () => { throw new Error('Not in the demo'); };
export { none as createHash, none as createHmac, none as timingSafeEqual, none as writeFileSync, none as mkdirSync, none as unlinkSync };
export const existsSync = () => false, join = (...a) => a.join('/');
