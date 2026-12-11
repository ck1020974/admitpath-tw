/* 網站數據：只有網站管理者（teacher_access.can_manage_accounts）看得到這個視窗。
   上半部「全站使用」來自 GoatCounter 公開計數（不分是否登入、無個人資料）；
   下半部「會員」來自 Supabase owner_site_stats()（只有總數與班群統計）。 */
(function () {
  'use strict';
  const GROUPS = ['資訊學群','工程學群','數理化學群','醫藥衛生學群','生命科學學群','生物資源學群','地球環境學群','建築設計學群','藝術學群','社會心理學群','大眾傳播學群','外語學群','文史哲學群','教育學群','法政學群','管理學群','財經學群','遊憩運動學群','不分系學群'];
  const SITE_EVENTS = [
    ['/site-visit', '網站造訪'],
    ['placement-run', '落點分析'],
    ['curiosity-result', '完成學群探索'],
    ['compare-add', '加入追蹤'],
  ];
  const fmt = new Intl.NumberFormat('zh-Hant-TW');
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pct = (part, whole) => whole ? Math.round(part / whole * 100) + '%' : '—';

  function counterBase() {
    const config = window.YUHSIN_USAGE_CONFIG || {};
    const code = /^[a-z0-9-]{2,50}$/.test(config.goatcounterCode || '') ? config.goatcounterCode : '';
    const start = /^\d{4}-\d{2}-\d{2}$/.test(config.visitorStartDate || '') ? config.visitorStartDate : '';
    return code ? { code, start } : null;
  }

  // GoatCounter 的公開計數：沒有紀錄的事件會回 404，視為 0。
  async function count(base, path) {
    const query = base.start ? `?start=${base.start}` : '';
    const response = await fetch(`https://${base.code}.goatcounter.com/counter/${encodeURIComponent(path)}.json${query}`, { credentials: 'omit' });
    if (response.status === 404) return 0;
    if (!response.ok) throw new Error('counter ' + response.status);
    const data = await response.json();
    const value = Number(String(data.count ?? '').replace(/[^\d]/g, ''));
    return Number.isSafeInteger(value) ? value : 0;
  }

  async function countAll(base, paths) {
    const result = new Map(); let index = 0, failed = 0;
    async function worker() {
      while (index < paths.length) {
        const path = paths[index++];
        try { result.set(path, await count(base, path)); } catch { result.set(path, null); failed++; }
      }
    }
    await Promise.all(Array.from({ length: 4 }, worker));
    return { result, failed };
  }

  // 2026/11/02 18:00 以前，登入學生加入追蹤沒有送到 GoatCounter；這段期間的會員追蹤從資料庫補計。
  const BACKFILL_BEFORE = '2026-11-02T10:00:00Z';
  const normalize = value => String(value || '').toLowerCase().replace(/\s+/g, '').replace(/[（(].*?[）)]/g, '');
  let groupIndex = null;
  async function loadGroupIndex() {
    if (groupIndex) return groupIndex;
    const rows = await fetch('../data/group_departments.json', { credentials: 'omit' }).then(r => r.ok ? r.json() : []);
    const index = new Map();
    for (const row of Array.isArray(rows) ? rows : []) {
      if (row.groupName === '跨領域') continue;
      const key = normalize(row.schoolDepartmentName);
      if (!index.has(key)) index.set(key, new Set());
      index.get(key).add(row.groupName);
    }
    return (groupIndex = index);
  }
  async function backfill(client) {
    if (typeof client?.adminTrackingAddedBefore !== 'function') return null;
    const [rows, index] = await Promise.all([client.adminTrackingAddedBefore(BACKFILL_BEFORE), loadGroupIndex().catch(() => new Map())]);
    const groups = new Map();
    for (const row of rows) for (const g of [...(index.get(normalize(row.school_name + row.department_name)) || [])].slice(0, 3)) groups.set(g, (groups.get(g) || 0) + 1);
    return { total: rows.length, groups };
  }

  const num = value => value === null || value === undefined ? '—' : fmt.format(value);

  async function renderSite(box, client) {
    const base = counterBase();
    if (!base) { box.innerHTML = '<p class="os-note">全站統計尚未啟用。</p>'; return; }
    box.innerHTML = '<p class="os-note">正在讀取全站統計…</p>';
    const paths = [...SITE_EVENTS.map(([path]) => path), ...GROUPS.flatMap(g => [`detail-group/${g}`, `compare-group/${g}`])];
    const [{ result, failed }, extra] = await Promise.all([countAll(base, paths), backfill(client).catch(() => null)]);
    // 補計：加入追蹤與各學群的「加入追蹤」加上資料庫裡漏記的會員追蹤。
    if (extra?.total) {
      if (result.get('compare-add') !== null) result.set('compare-add', (result.get('compare-add') || 0) + extra.total);
      for (const [g, n] of extra.groups) { const key = `compare-group/${g}`; if (result.get(key) !== null) result.set(key, (result.get(key) || 0) + n); }
    }
    if (failed === paths.length) { box.innerHTML = '<p class="os-note">全站統計暫時讀不到，請稍後再試，或直接到 GoatCounter 後台查看。</p>'; return; }
    const cards = SITE_EVENTS.map(([path, label]) => `<div class="os-card"><span>${esc(label)}</span><b>${num(result.get(path))}</b></div>`).join('');
    // 依「加入追蹤」排名（比打開詳情更能代表興趣），前 5 名用長條，其餘收合。
    const rows = GROUPS.map(g => ({ g, detail: result.get(`detail-group/${g}`), compare: result.get(`compare-group/${g}`) }))
      .sort((a, b) => (b.compare || 0) - (a.compare || 0) || (b.detail || 0) - (a.detail || 0));
    const max = Math.max(1, ...rows.map(r => r.compare || 0));
    const bar = r => `<li><span class="os-bar-name">${esc(r.g)}</span><span class="os-bar-track"><span class="os-bar" style="width:${Math.round((r.compare || 0) / max * 100)}%"></span></span><b>${num(r.compare)}</b><small>詳情 ${num(r.detail)}</small></li>`;
    box.innerHTML = `<div class="os-cards os-cards-4">${cards}</div>
      <h4>熱門學群 <small>依加入追蹤次數</small></h4>
      <ol class="os-bars">${rows.slice(0, 5).map(bar).join('')}</ol>
      <details class="os-more"><summary>看全部學群</summary><ol class="os-bars" start="6">${rows.slice(5).map(bar).join('')}</ol></details>`;
  }

  function renderMembers(box, stats) {
    const t = stats.totals || {};
    const avg = t.tracking_users ? (t.tracking_items / t.tracking_users).toFixed(1) : '';
    const cards = [
      ['登入過', `${num(t.signed_in)}<em> / ${num(t.students)}</em>`, `${pct(t.signed_in, t.students)}・近 7 天 ${num(t.active_7d)} 人`],
      ['完成探索', num(t.explored), pct(t.explored, t.students)],
      ['有追蹤', num(t.tracking_users), t.tracking_items ? `共 ${num(t.tracking_items)} 個・平均 ${avg} 個` : ''],
    ].map(([label, value, sub]) => `<div class="os-card"><span>${esc(label)}</span><b>${value}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</div>`).join('');
    const groupRows = stats.groups || [];
    const groups = groupRows.map(g => `<tr><th scope="row">${esc(g.group)}</th><td class="num">${num(g.students)}</td><td class="num">${num(g.signed_in)}<small>${pct(g.signed_in, g.students)}</small></td><td class="num">${num(g.explored)}<small>${pct(g.explored, g.students)}</small></td><td class="num">${num(g.tracking_users)}<small>${pct(g.tracking_users, g.students)}</small></td></tr>`).join('');
    const item = (d, i) => `<li><span class="os-rank">${i + 1}</span><span>${esc(d.school)} ${esc(d.department)}</span><b>${num(d.students)} 人</b></li>`;
    const deps = stats.top_departments || [];
    box.innerHTML = `<div class="os-cards os-cards-3">${cards}</div>
      <h4>熱門追蹤校系</h4>
      ${deps.length ? `<ol class="os-top">${deps.slice(0, 5).map(item).join('')}</ol>${deps.length > 5 ? `<details class="os-more"><summary>看全部</summary><ol class="os-top">${deps.slice(5).map((d, i) => item(d, i + 5)).join('')}</ol></details>` : ''}` : '<p class="os-note">還沒有學生追蹤校系。</p>'}
      ${groupRows.length ? `<details class="os-more os-groups"><summary>各班群（${groupRows.length} 個）</summary><table class="os-table"><thead><tr><th scope="col">班群</th><th scope="col" class="num">人數</th><th scope="col" class="num">登入過</th><th scope="col" class="num">完成探索</th><th scope="col" class="num">有追蹤</th></tr></thead><tbody>${groups}</tbody></table></details>` : ''}`;
  }

  // ── 詳細使用紀錄：Supabase owner_usage_report()，全站訪客逐校系、逐按鈕的匿名計數 ──
  const KIND_LABELS = { view: '頁面瀏覽', 'detail-open': '打開校系詳情', 'track-add': '加入追蹤', 'track-remove': '移除追蹤', filter: '校系查詢篩選', 'placement-filter': '落點分析條件', feature: '功能點擊' };
  const CHANNELS = { personal_application: '個人申請', star_recommendation: '繁星推薦', tech_application: '四技申請', exam_distribution: '分發入學', special_selection: '特殊選才', all: '全部管道' };
  const FILTER_NAMES = { channel: '入學管道', year: '年度', school: '學校', scope: '學校範圍', region: '地區', category: '學類捷徑', dual: '雙聯學位', keyword: '關鍵字搜尋', group: '學群', 'group-category': '學類', 'adv-group': '精準篩選・學群', 'adv-school': '精準篩選・學校', 'adv-exclude': '精準篩選・排除科目', 'adv-special': '精準篩選・特殊招生', 'apply-scope': '申請範圍', ownership: '公私立', top: '只看頂大', special: '特殊招生', subject: '有輸入的科目' };
  const VALUE_LABELS = { ...CHANNELS, on: '開啟', university: '一般大學', tech: '科大', public: '公立', private: '私立', top: '頂大', include: '包含', only: '只看', taipei: '雙北', taoyuan: '桃竹苗', taichung: '中彰投', chiayi: '雲嘉南', east: '宜花東', kaoping: '高屏', islands: '離島', 'area-north': '北部', 'area-central': '中部', 'area-south': '南部', 'area-east': '東部' };
  const VIEW_LABELS = { 'site-visit': '網站造訪（每次開啟）', 'view/overview': '首頁', 'view/workbench': '校系查詢', 'view/placement': '落點分析', 'view/explorer': '十八學群', 'view/compare': '追蹤清單', 'view/quality': '資料品質', curiosity: '學群探索' };
  const FEATURE_LABELS = { 'placement-run': '查看落點分析結果', 'official-link': '點官方簡章', 'contact-click': '錯誤回報與贊助', 'from-curiosity': '從學群探索結果進入', 'explorer-to-workbench': '十八學群帶條件到校系查詢' };
  const FEATURE_PREFIXES = [['official-link|', '官方簡章・'], ['home-entry/', '首頁入口・'], ['explorer-group/', '打開學群・'], ['explorer-category/', '打開學類・'], ['placement-category-', '落點學類捷徑・']];

  function usageLabel(kind, key) {
    if (kind === 'detail-open') { const [school, dept, channel] = key.split('|'); return `${school} ${dept || ''}${channel ? `（${CHANNELS[channel] || channel}）` : ''}`; }
    if (kind === 'track-add' || kind === 'track-remove' || kind === 'track-net') return key.replace('|', ' ');
    if (kind === 'filter' || kind === 'placement-filter') { const [name, ...rest] = key.split('='); const value = rest.join('='); return value ? `${FILTER_NAMES[name] || name}：${VALUE_LABELS[value] || value}` : (FILTER_NAMES[name] || name); }
    if (kind === 'view') return VIEW_LABELS[key] || key;
    if (kind === 'feature') { if (FEATURE_LABELS[key]) return FEATURE_LABELS[key]; for (const [prefix, label] of FEATURE_PREFIXES) if (key.startsWith(prefix)) return label + key.slice(prefix.length).replace('|', ' '); return key; }
    return key;
  }

  const taipeiDay = (offset = 0) => new Date(Date.now() + 8 * 3600e3 - offset * 86400e3).toISOString().slice(0, 10);
  const RANGES = [['today', '今天', () => [taipeiDay(), taipeiDay()]], ['7d', '近 7 天', () => [taipeiDay(6), taipeiDay()]], ['30d', '近 30 天', () => [taipeiDay(29), taipeiDay()]], ['all', '全部', () => [null, null]]];

  function usageList(title, kind, items, extra = '') {
    if (!items?.length) return `<h4>${esc(title)}</h4><p class="os-note">這段期間還沒有紀錄。</p>`;
    const max = Math.max(1, ...items.map(item => item.n));
    const row = (item, i) => `<li><span class="os-rank">${i + 1}</span><span class="os-usage-name">${esc(usageLabel(kind, item.key))}</span><span class="os-bar-track"><span class="os-bar" style="width:${Math.round(item.n / max * 100)}%"></span></span><b>${num(item.n)}</b>${item.sub ? `<small>${esc(item.sub)}</small>` : ''}</li>`;
    return `<h4>${esc(title)} <small>${extra || `共 ${num(items.length)} 項`}</small></h4>
      <ol class="os-usage">${items.slice(0, 10).map(row).join('')}</ol>
      ${items.length > 10 ? `<details class="os-more"><summary>看全部 ${num(items.length)} 項</summary><ol class="os-usage">${items.slice(10).map((item, i) => row(item, i + 10)).join('')}</ol></details>` : ''}`;
  }

  function netTracked(top) {
    const map = new Map();
    (top['track-add'] || []).forEach(item => map.set(item.key, { key: item.key, add: item.n, remove: 0 }));
    (top['track-remove'] || []).forEach(item => { const row = map.get(item.key) || { key: item.key, add: 0, remove: 0 }; row.remove = item.n; map.set(item.key, row); });
    return [...map.values()].map(row => ({ key: row.key, n: Math.max(0, row.add - row.remove), sub: `加入 ${row.add}・移除 ${row.remove}` }))
      .filter(row => row.n > 0).sort((a, b) => b.n - a.n || a.key.localeCompare(b.key, 'zh-Hant'));
  }

  function csvDownload(report, rangeLabel) {
    const cell = value => `"${String(value ?? '').replace(/"/g, '""')}"`;
    const lines = [['類別', '項目', '原始代碼', '次數'].map(cell).join(',')];
    Object.entries(report.top || {}).forEach(([kind, items]) => items.forEach(item => lines.push([KIND_LABELS[kind] || kind, usageLabel(kind, item.key), item.key, item.n].map(cell).join(','))));
    lines.push('', ['日期', '類別', '次數'].map(cell).join(','));
    (report.daily || []).forEach(row => lines.push([row.day, KIND_LABELS[row.kind] || row.kind, row.n].map(cell).join(',')));
    const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `祐馨升學網使用紀錄_${rangeLabel}_${taipeiDay()}.csv`;
    document.body.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  async function renderUsage(box, client, rangeId = '30d') {
    if (typeof client?.ownerUsageReport !== 'function') { box.innerHTML = '<p class="os-note">此版本尚未支援詳細使用紀錄。</p>'; return; }
    const range = RANGES.find(r => r[0] === rangeId) || RANGES[2];
    const [from, to] = range[2]();
    const tabs = `<div class="os-range" role="group" aria-label="統計期間">${RANGES.map(([id, label]) => `<button type="button" data-usage-range="${id}" aria-pressed="${id === range[0]}">${label}</button>`).join('')}<button type="button" class="os-csv" data-usage-csv disabled>下載 CSV</button></div>`;
    box.innerHTML = tabs + '<p class="os-note">正在讀取…</p>';
    const bind = report => {
      box.querySelectorAll('[data-usage-range]').forEach(button => button.addEventListener('click', () => renderUsage(box, client, button.dataset.usageRange)));
      const csv = box.querySelector('[data-usage-csv]');
      if (csv && report) { csv.disabled = false; csv.addEventListener('click', () => csvDownload(report, range[1].replace(/\s/g, ''))); }
    };
    let report;
    try { report = await client.ownerUsageReport(from, to); }
    catch { box.innerHTML = tabs + '<p class="os-note">詳細使用紀錄暫時讀不到，請稍後再試。</p>'; bind(null); return; }
    if (!report) { box.innerHTML = tabs + '<p class="os-note">沒有權限讀取詳細使用紀錄。</p>'; bind(null); return; }
    const totals = report.totals || {};
    const top = report.top || {};
    const visits = (top.view || []).find(item => item.key === 'site-visit')?.n || 0;
    const cards = [['網站造訪', visits], ['打開校系詳情', totals['detail-open'] || 0], ['加入追蹤', totals['track-add'] || 0], ['移除追蹤', totals['track-remove'] || 0], ['篩選按鈕', totals.filter || 0], ['落點分析條件', totals['placement-filter'] || 0]]
      .map(([label, value]) => `<div class="os-card"><span>${esc(label)}</span><b>${num(value)}</b></div>`).join('');
    // 每日：網站造訪以外的類別直接加總；最新日期在上。
    const days = new Map();
    (report.daily || []).forEach(row => { if (!days.has(row.day)) days.set(row.day, {}); days.get(row.day)[row.kind] = row.n; });
    const dayCols = ['view', 'detail-open', 'track-add', 'filter', 'placement-filter', 'feature'];
    const dayRows = [...days.entries()].sort((a, b) => b[0].localeCompare(a[0]));
    const daily = dayRows.length ? `<h4>每日數量 <small>${num(dayRows.length)} 天</small></h4>
      <div class="os-scroll"><table class="os-table"><thead><tr><th scope="col">日期</th>${dayCols.map(kind => `<th scope="col" class="num">${esc(KIND_LABELS[kind])}</th>`).join('')}</tr></thead>
      <tbody>${dayRows.slice(0, 31).map(([day, row]) => `<tr><th scope="row">${esc(day)}</th>${dayCols.map(kind => `<td class="num">${num(row[kind] || 0)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : '';
    const firstDay = report.first_day ? `紀錄自 ${report.first_day} 起；追蹤次數含啟用前登入學生的追蹤清單。` : '';
    box.innerHTML = tabs + `<div class="os-cards os-cards-6">${cards}</div>
      ${usageList('熱門追蹤校系', 'track-net', netTracked(top), '加入減移除，排在校系查詢最前面的依據')}
      ${usageList('最常打開的校系', 'detail-open', top['detail-open'])}
      ${usageList('校系查詢篩選按鈕', 'filter', top.filter)}
      ${usageList('落點分析使用的條件', 'placement-filter', top['placement-filter'])}
      ${usageList('功能點擊', 'feature', top.feature)}
      ${usageList('頁面瀏覽', 'view', top.view)}
      ${daily}
      <p class="os-note">只記錄次數，不記錄 IP、帳號、分數或搜尋文字。每一類最多列前 200 項，完整明細可下載 CSV。${esc(firstDay)}</p>`;
    bind(report);
  }

  window.YuhsinOwnerStats = {
    open(dialog, stats, client) {
      renderUsage(dialog.querySelector('#ownerUsage'), client).catch(() => { dialog.querySelector('#ownerUsage').innerHTML = '<p class="os-note">詳細使用紀錄暫時讀不到，請稍後再試。</p>'; });
      renderMembers(dialog.querySelector('#ownerMembers'), stats);
      const updated = dialog.querySelector('#ownerUpdated');
      if (updated) updated.textContent = stats.generated_at ? '更新時間 ' + new Intl.DateTimeFormat('zh-TW', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Taipei' }).format(new Date(stats.generated_at)) : '';
      dialog.showModal();
      renderSite(dialog.querySelector('#ownerSite'), client).catch(() => { dialog.querySelector('#ownerSite').innerHTML = '<p class="os-note">全站統計暫時讀不到，請稍後再試。</p>'; });
    },
  };
})();
