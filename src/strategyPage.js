/**
 * 单条策略详情页（分享链接 /s/<hash> 的落地页）
 *  - 服务端直出内容，微信/QQ/飞书抓取链接时能拿到标题和摘要（OG 标签）
 *  - 不需要 JS 也能读到完整策略；子条件分析由前端按需拉 /api/split
 */
function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function riskColor(level) {
  if (level === '高') return ['#fef2f2', '#dc2626'];
  if (level === '中') return ['#fffbeb', '#d97706'];
  return ['#f0fdf4', '#16a34a'];
}

function renderStrategyPage(row, opts = {}) {
  const origin = opts.origin || '';
  const url = `${origin}/s/${row.hash}`;
  const title = row.title || '选股策略';
  const desc = String(row.text || '').slice(0, 120);
  const [riskBg, riskFg] = riskColor(row.riskLevel);
  const tags = (row.tags || []).map(t => `<span class="tag">${esc(t)}</span>`).join('');

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · 选股策略库</title>
<meta name="description" content="${esc(desc)}">
<meta property="og:type" content="article">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(url)}">
<link rel="canonical" href="${esc(url)}">
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif; background: #f5f6fa; color: #2d3436; font-size: 14px; line-height: 1.7; }
  .header { background: #fff; padding: 14px 20px; border-bottom: 1px solid #e4e7ed; display: flex; align-items: center; gap: 14px; flex-wrap: wrap; }
  .header a { color: #409eff; text-decoration: none; font-size: 13px; }
  .header a:hover { text-decoration: underline; }
  .header h1 { font-size: 15px; color: #2c3e50; font-weight: 600; }
  .wrap { max-width: 860px; margin: 0 auto; padding: 20px 16px 60px; }
  .card { background: #fff; border-radius: 10px; padding: 20px 22px; border: 1px solid #ebeef5; margin-bottom: 14px; }
  .card h2 { font-size: 16px; color: #303133; line-height: 1.6; margin-bottom: 12px; }
  .text { color: #303133; font-size: 14px; line-height: 1.9; white-space: pre-wrap; word-break: break-word; }
  .meta-row { display: flex; gap: 10px; margin-top: 14px; flex-wrap: wrap; align-items: center; }
  .badge { padding: 2px 9px; border-radius: 4px; font-size: 11px; }
  .badge-composite { background: #f0f9eb; color: #67c23a; font-weight: 600; }
  .badge-usage { background: #fef0f0; color: #f56c6c; }
  .badge-seg { background: #fdf6ec; color: #e6a23c; }
  .badge-fund { background: #ecf5ff; color: #409eff; }
  .badge-plain { background: #f4f4f5; color: #71717a; }
  .tag { padding: 3px 10px; background: #ecf5ff; color: #409eff; border-radius: 12px; font-size: 12px; border: 1px solid #d9ecff; cursor: pointer; text-decoration: none; }
  .tag:hover { opacity: .85; }
  .advice div { margin-bottom: 4px; color: #475569; font-size: 13px; }
  .advice b { color: #303133; }
  .actions { display: flex; gap: 10px; flex-wrap: wrap; margin-top: 4px; }
  .btn { padding: 8px 16px; border-radius: 6px; border: 1px solid #dcdfe6; background: #fff; color: #606266; font-size: 13px; cursor: pointer; text-decoration: none; display: inline-flex; align-items: center; gap: 6px; }
  .btn:hover { color: #409eff; border-color: #409eff; }
  .btn.primary { background: #409eff; border-color: #409eff; color: #fff; }
  .btn.primary:hover { background: #66b1ff; }
  .btn.copied { color: #67c23a; border-color: #67c23a; }
  .link-box { margin-top: 12px; display: flex; gap: 8px; flex-wrap: wrap; }
  .link-box input { flex: 1; min-width: 240px; padding: 8px 12px; border: 1px solid #e4e7ed; border-radius: 6px; background: #fafbfc; color: #606266; font-size: 12px; }
  .sec-title { font-size: 13px; color: #909399; margin: 18px 0 8px; }
  .sub-cond { background: #fafbfc; border-radius: 8px; padding: 10px 14px; margin-bottom: 8px; font-size: 13px; }
  .sub-cond .sc-text { font-weight: 600; color: #303133; margin-bottom: 4px; }
  .sc-scope { display: inline-block; background: #ecf5ff; color: #409eff; padding: 1px 6px; border-radius: 3px; font-size: 11px; margin-right: 6px; font-weight: normal; }
  .sc-freq { color: #909399; font-size: 11px; font-weight: normal; }
  .sc-row { color: #606266; }
  .sc-row b { color: #303133; }
  .sc-limit { color: #e6a23c; }
  .hint { color: #909399; font-size: 12px; }
  .footer { text-align: center; color: #c0c4cc; font-size: 12px; margin-top: 24px; }
  @media (max-width: 560px) { .wrap { padding: 12px 10px 40px; } .card { padding: 16px; } }
</style>
</head>
<body>
<div class="header">
  <a href="/">← 返回策略库</a>
  <h1>📊 选股策略详情</h1>
</div>
<div class="wrap">
  <div class="card">
    <h2>${esc(title)}</h2>
    <div class="text">${esc(row.text)}</div>
    <div class="meta-row">
      <span class="badge badge-composite">综合 ${esc(Number(row.compositeScore).toFixed(3))}</span>
      <span class="badge badge-usage">使用 ${esc(row.usage)} 次</span>
      <span class="badge badge-seg">${esc(row.segments)} 个条件</span>
      ${row.hasFundamental ? '<span class="badge badge-fund">含财务</span>' : ''}
      <span class="badge badge-plain">${esc(row.style)}</span>
      <span class="badge" style="background:${riskBg};color:${riskFg}">风险${esc(row.riskLevel)}</span>
      ${tags}
    </div>
  </div>

  <div class="card advice">
    <div>🟢 买入：<b>${esc(row.buyTiming)}</b>（持有 ${esc(row.holdingPeriod)}）</div>
    <div>🔴 卖出：${esc(row.sellTiming)}</div>
    <div>🛡 止损：${esc(row.stopLoss)} ｜ 止盈：${esc(row.takeProfit)}</div>
  </div>

  <div class="card">
    <div class="actions">
      <button class="btn primary" id="copyLink">🔗 复制分享链接</button>
      <button class="btn" id="copyText">📋 复制策略文本</button>
      <button class="btn" id="toggleConds">▸ 拆分看子条件</button>
    </div>
    <div class="link-box">
      <input id="linkInput" readonly value="${esc(url)}">
    </div>
    <div class="hint" style="margin-top:8px">这条链接直接指向本策略，发给别人打开即可看到同样的内容。</div>
    <div id="conds" style="margin-top:14px"></div>
  </div>

  <div class="footer">策略 ID：<span id="sid">${esc(row.hash)}</span> · 链接长期有效（策略内容不变则地址不变）</div>
</div>

<script>
const TEXT = ${JSON.stringify(row.text)};
const LINK = ${JSON.stringify(url)};

async function copy(str, btn, okLabel, backLabel) {
  try {
    await navigator.clipboard.writeText(str);
  } catch (e) {
    const ta = document.createElement('textarea');
    ta.value = str; document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch (_) {}
    document.body.removeChild(ta);
  }
  btn.textContent = okLabel;
  btn.classList.add('copied');
  setTimeout(() => { btn.textContent = backLabel; btn.classList.remove('copied'); }, 1600);
}

document.getElementById('copyLink').onclick = (e) => copy(LINK, e.target, '✓ 链接已复制', '🔗 复制分享链接');
document.getElementById('copyText').onclick = (e) => copy(TEXT, e.target, '✓ 已复制', '📋 复制策略文本');
document.getElementById('linkInput').onclick = (e) => e.target.select();

let loaded = false;
document.getElementById('toggleConds').onclick = async (e) => {
  const btn = e.target;
  const box = document.getElementById('conds');
  if (loaded) {
    box.innerHTML = '';
    loaded = false;
    btn.textContent = '▸ 拆分看子条件';
    return;
  }
  btn.textContent = '▾ 收起子条件';
  box.innerHTML = '<div class="hint">加载中...</div>';
  try {
    const r = await fetch('/api/split', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: TEXT }),
    });
    const data = await r.json();
    const list = data.conditions || [];
    box.innerHTML = list.length
      ? '<div class="sec-title">子条件拆解（' + list.length + ' 项）</div>' + list.map(c => \`
        <div class="sub-cond">
          <div class="sc-text">\${escapeHtml(c.text)}
            <span class="sc-scope">\${escapeHtml(c.scope || '')}</span>
            <span class="sc-freq">出现 \${c.freq || 0} 次</span>
          </div>
          \${c.value ? '<div class="sc-row"><b>价值：</b>' + escapeHtml(c.value) + '</div>' : ''}
          \${c.func ? '<div class="sc-row"><b>作用：</b>' + escapeHtml(c.func) + '</div>' : ''}
          \${c.features ? '<div class="sc-row"><b>特点：</b>' + escapeHtml(c.features) + '</div>' : ''}
          \${c.range ? '<div class="sc-row"><b>适用范围：</b>' + escapeHtml(c.range) + '</div>' : ''}
          \${c.limitations ? '<div class="sc-row sc-limit"><b>局限/不足：</b>' + escapeHtml(c.limitations) + '</div>' : ''}
        </div>\`).join('')
      : '<div class="hint">未能拆出子条件</div>';
    loaded = true;
  } catch (err) {
    box.innerHTML = '<div class="hint" style="color:#f56c6c">加载失败</div>';
  }
};

function escapeHtml(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
</script>
</body>
</html>`;
}

function renderNotFound(hash) {
  return `<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="UTF-8"><title>策略不存在 · 选股策略库</title>
<style>body{font-family:-apple-system,"PingFang SC",sans-serif;background:#f5f6fa;color:#2d3436;display:flex;align-items:center;justify-content:center;height:100vh;margin:0}
.box{background:#fff;border:1px solid #ebeef5;border-radius:10px;padding:36px 44px;text-align:center;max-width:480px}
h1{font-size:17px;margin:0 0 10px}p{color:#909399;font-size:13px;line-height:1.8;margin:0 0 18px}
a{display:inline-block;padding:8px 18px;background:#409eff;color:#fff;border-radius:6px;text-decoration:none;font-size:13px}</style>
</head><body><div class="box"><h1>这条策略链接已失效</h1>
<p>编号 <code>${esc(hash)}</code> 未找到对应策略。<br>可能策略已被移除，或链接复制不完整。</p>
<a href="/">回到策略库重新检索</a></div></body></html>`;
}

module.exports = { renderStrategyPage, renderNotFound };
