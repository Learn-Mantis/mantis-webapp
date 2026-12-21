import { sqlJsOpener, type OpenDb, type SqlJsStatic } from './apkg';

let sql: Promise<SqlJsStatic> | null = null;

/** Web: sql.js's pure-JS build (the web bundle doesn't go through Hermes). */
export async function sqliteOpener(): Promise<OpenDb> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  sql ??= (require('sql.js/dist/sql-asm.js') as () => Promise<SqlJsStatic>)();
  return sqlJsOpener(await sql);
}
