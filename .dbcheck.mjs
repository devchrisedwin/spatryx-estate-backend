import 'dotenv/config';
import pg from 'pg';
const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
await c.connect();
const r = await c.query(
  "select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by table_name",
);
console.log(`count=${r.rowCount}`);
console.log(r.rows.map((row) => row.table_name).join('\n'));
await c.end();
