#!/usr/bin/env node
/**
 * 回填 hash 列：为老的策略行写入稳定分享标识（md5(text) 前 12 位）。
 *
 *   npm run hashes          增量回填（只处理 hash 为空的行）
 *   npm run hashes -- --all  强制重算全部行（正常不需要）
 *
 * 幂等：可随 watch 进程同时运行；写锁由 busy_timeout 排队等待。
 */
const fs = require('fs');
const Database = require('better-sqlite3');
const { SHARD_COUNT, shardPath, textHash, ensureHashColumn } = require('../src/buildIndex');

const FORCE = process.argv.includes('--all');
const CHUNK = 2000;

function migrateShard(i) {
  const p = shardPath(i);
  if (!fs.existsSync(p)) return { shard: i, rows: 0, skipped: true };
  const db = new Database(p);
  db.pragma('journal_mode = DELETE');
  db.pragma('busy_timeout = 8000');
  ensureHashColumn(db);

  const where = FORCE ? '' : 'WHERE hash IS NULL OR hash = \'\'';
  const rows = db.prepare(`SELECT id, text, hash FROM strategies ${where}`).all();
  if (!rows.length) {
    db.close();
    return { shard: i, rows: 0 };
  }
  const upd = db.prepare('UPDATE strategies SET hash = ? WHERE id = ?');
  let n = 0;
  for (let off = 0; off < rows.length; off += CHUNK) {
    const slice = rows.slice(off, off + CHUNK);
    db.transaction(() => {
      for (const r of slice) {
        const h = textHash(r.text);
        if (!FORCE && r.hash === h) continue;
        upd.run(h, r.id);
        n++;
      }
    })();
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_strategies_hash ON strategies(hash)');
  const left = db.prepare("SELECT COUNT(*) c FROM strategies WHERE hash IS NULL OR hash = ''").get().c;
  db.close();
  return { shard: i, rows: n, left };
}

let total = 0;
let leftover = 0;
for (let i = 0; i < SHARD_COUNT; i++) {
  const r = migrateShard(i);
  if (r.skipped) {
    console.log(`分片 ${i}：不存在，跳过`);
    continue;
  }
  total += r.rows;
  leftover += r.left || 0;
  console.log(`分片 ${i}：回填 ${r.rows} 行${r.left ? `（剩余待回填 ${r.left}）` : ''}`);
}
console.log(`\n完成：共回填 ${total} 行，仍缺 hash ${leftover} 行`);
