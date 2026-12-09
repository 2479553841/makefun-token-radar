// Token Radar's dashboard. It reads window.RADAR (written beside dashboard/ by main.ts) and
// renders the ranked board, a filterable table, a per-protocol detail drawer with the model's own
// inputs and the protocol's farm plan, the live-token comparison and the methodology. No network:
// every byte it shows is in data.js. The page recomputes a row from the snapshot figures and
// checks the number board.json carries, so the page's code and the board's data are visibly the
// same arithmetic. Deep links: #detail/<slug> opens a protocol, #filter/<category> filters the
// board to one category.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var rows = DATA.rows || [];
  var live = DATA.live || [];
  var comps = DATA.comps || [];
  var model = DATA.model || {};
  var state = { q: '', category: 'all', chain: 'all', minTvl: 0, sort: 'implied', watchOnly: false, tab: 'board', selected: null };

  var $ = function (id) { return document.getElementById(id); };
  var app = $('board');

  var usd0 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd0.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(1) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function fmtMult(n) { return (n === null || n === undefined || !isFinite(n)) ? 'n/a' : '×' + n.toFixed(2); }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

  // The model in one function: the page recomputes a row from the snapshot figures and checks the
  // number board.json carries, so the page's code and the board's data are visibly the same arithmetic.
  function impliedOf(row) {
    var growth = Math.min(model.growth_cap, Math.max(model.growth_floor, row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d));
    var growthMult = 1 + (growth / 100) * model.growth_weight;
    var age = row.age_days === null || row.age_days === undefined ? model.unknown_age_days : row.age_days;
    var maturity = model.maturity_floor + (Math.min(Math.max(age, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
    var extra = Math.min(Math.max((row.chains || []).length - 1, 0), model.breadth_max_chains);
    var breadth = 1 + model.breadth_per_chain * extra;
    return Math.max(1, Math.round(row.tvl_usd * row.comp_multiple * growthMult * maturity * breadth));
  }

  // ---- header stats -------------------------------------------------------
  function renderStats() {
    var total = DATA.total_implied_usd || 0;
    var top = rows[0];
    var growing = rows.filter(function (r) { return (r.change_7d || 0) > 0; }).length;
    $('stats').innerHTML =
      '<div class="stat"><b>' + rows.length + '</b><span>Ranked</span></div>' +
      '<div class="stat"><b>' + DATA.watchlist_size + '</b><span>Watchlist</span></div>' +
      '<div class="stat"><b>' + fmtUsd(total) + '</b><span>Total implied</span></div>' +
      '<div class="stat"><b>' + (top ? esc(top.name) : '—') + '</b><span>Top: ' + (top ? fmtUsd(top.implied_value_usd) : '—') + '</span></div>' +
      '<div class="stat"><b>' + growing + '</b><span>Growing in 7d</span></div>';
    $('footline').textContent = 'Snapshot as of ' + DATA.as_of + ' · watchlist floor $' + (DATA.floor_usd || 0).toLocaleString('en-US') +
      ' TVL · model ' + DATA.model_version + ' · ' + rows.length + ' pre-token protocols ranked, ' + DATA.watchlist_size +
      ' on the watchlist · implied values are this entry\u2019s own claim, not a prediction.';
  }

  // ---- filters ------------------------------------------------------------
  function fillSelects() {
    var cats = {}, chains = {};
    rows.forEach(function (r) {
      if (r.category) cats[r.category] = 1;
      (r.chains || []).forEach(function (c) { chains[c] = 1; });
    });
    Object.keys(cats).sort().forEach(function (c) {
      var o = document.createElement('option'); o.value = c; o.textContent = c; $('cat').appendChild(o);
    });
    Object.keys(chains).sort().forEach(function (c) {
      var o = document.createElement('option'); o.value = c; o.textContent = c; $('chain').appendChild(o);
    });
  }

  function filtered() {
    var q = state.q.trim().toLowerCase();
    var list = rows.filter(function (r) {
      if (state.watchOnly && !r.on_watchlist) return false;
      if (state.category !== 'all' && r.category !== state.category) return false;
      if (state.chain !== 'all' && (r.chains || []).indexOf(state.chain) < 0) return false;
      if (r.tvl_usd < state.minTvl) return false;
      if (q && (r.name + ' ' + r.slug + ' ' + (r.category || '')).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
    var key = state.sort;
    list.sort(function (a, b) {
      if (key === 'tvl') return b.tvl_usd - a.tvl_usd;
      if (key === 'growth') return (b.change_7d || 0) - (a.change_7d || 0);
      if (key === 'age') return (b.age_days || 0) - (a.age_days || 0);
      if (key === 'rank') return a.rank - b.rank;
      return b.implied_value_usd - a.implied_value_usd;
    });
    return list;
  }

  function renderBoard() {
    var list = filtered();
    var tb = $('rows');
    tb.innerHTML = '';
    $('count').textContent = list.length + ' of ' + rows.length + ' protocols' +
      (state.watchOnly ? ' · watchlist only' : '') +
      (state.category !== 'all' ? ' · ' + state.category : '') +
      (state.chain !== 'all' ? ' · ' + state.chain : '');
    if (!list.length) {
      tb.innerHTML = '<tr><td colspan="9"><div class="empty">No protocol matches this filter. Clear the search or widen the filters.</div></td></tr>';
      return;
    }
    var frag = document.createDocumentFragment();
    list.forEach(function (r) {
      var tr = document.createElement('tr');
      if (r.on_watchlist) tr.className = 'wl';
      tr.setAttribute('data-slug', r.slug);
      var ch = (r.change_7d === null || r.change_7d === undefined) ? 'n/a' : fmtPct(r.change_7d);
      var cls = (r.change_7d || 0) > 0 ? 'up' : (r.change_7d || 0) < 0 ? 'down' : '';
      var chains = (r.chains || []).slice(0, 3).map(function (c) { return '<span class="pill">' + esc(c) + '</span>'; }).join('') +
        ((r.chains || []).length > 3 ? '<span class="pill">+' + ((r.chains || []).length - 3) + '</span>' : '');
      tr.innerHTML =
        '<td>' + r.rank + '</td>' +
        '<td><span class="name">' + esc(r.name) + '</span>' + (r.on_watchlist ? '<span class="badge">WATCHLIST</span>' : '') +
        '<br><span class="slug">' + esc(r.slug) + '</span></td>' +
        '<td>' + esc(r.category || '—') + '</td>' +
        '<td>' + chains + '</td>' +
        '<td class="num">' + fmtUsd(r.tvl_usd) + '</td>' +
        '<td class="num ' + cls + '">' + ch + '</td>' +
        '<td class="num">' + fmtAge(r.age_days) + '</td>' +
        '<td class="num"><b>' + fmtUsd(r.implied_value_usd) + '</b></td>' +
        '<td class="num">' + fmtMult(r.comp_multiple) + '</td>';
      frag.appendChild(tr);
    });
    tb.appendChild(frag);
  }

  // ---- detail drawer --------------------------------------------------------
  function openDetail(slug) {
    var r = null;
    for (var i = 0; i < rows.length; i++) if (rows[i].slug === slug) { r = rows[i]; break; }
    var d = $('drawer');
    if (!r) { d.hidden = true; state.selected = null; return; }
    state.selected = slug;
    var checked = impliedOf(r);
    var match = checked === r.implied_value_usd ? 'matches the board' : 'differs from the board by ' + fmtUsd(Math.abs(checked - r.implied_value_usd));
    var base = Math.round(r.tvl_usd * r.comp_multiple);
    var steps = (r.farm_steps || []).map(function (s) {
      var m = s.match(/ Cost: (.*)\. Time: (.*)\.$/);
      var body = m ? s.slice(0, m.index) : s;
      var meta = m ? 'Cost: ' + m[1] + ' · Time: ' + m[2] : '';
      return '<li><p>' + esc(body) + '</p>' + (meta ? '<p class="meta">' + esc(meta) + '</p>' : '') + '</li>';
    }).join('');
    d.innerHTML =
      '<button class="close" type="button" aria-label="Close detail">×</button>' +
      '<h2>' + esc(r.name) + (r.on_watchlist ? '<span class="badge">WATCHLIST</span>' : '') + '</h2>' +
      '<p class="lede">Rank #' + r.rank + ' · ' + esc(r.category || 'uncategorised') + ' · ' + esc((r.chains || []).join(', ') || 'no chain listed') +
      ' · records no token.</p>' +
      '<dl class="kv">' +
      '<dt>Implied value</dt><dd><b>' + fmtUsd(r.implied_value_usd) + '</b></dd>' +
      '<dt>TVL</dt><dd>' + fmtUsd(r.tvl_usd) + '</dd>' +
      '<dt>7-day TVL change</dt><dd>' + fmtPct(r.change_7d) + '</dd>' +
      '<dt>Age since listing</dt><dd>' + fmtAge(r.age_days) + '</dd>' +
      '<dt>Chains</dt><dd>' + (r.chains || []).length + '</dd>' +
      '<dt>Listed</dt><dd>' + esc(r.listed_at || 'unknown') + '</dd>' +
      '</dl>' +
      '<h3>How the number is built</h3>' +
      '<dl class="kv">' +
      '<dt>Base — TVL × comp ' + fmtMult(r.comp_multiple) + '</dt><dd>' + fmtUsd(base) + '</dd>' +
      '<dt>Comp sample</dt><dd>' + (r.comp_sample > 0 ? r.comp_sample + ' tokenized ' + esc(r.category || 'uncategorised') + ' protocol' + (r.comp_sample === 1 ? '' : 's') + ' set this multiple' : 'no tokenized protocol in this category — global median used') + '</dd>' +
      '<dt>Growth multiplier</dt><dd>' + fmtMult(r.growth_multiplier) + '</dd>' +
      '<dt>Maturity multiplier</dt><dd>' + fmtMult(r.maturity_multiplier) + '</dd>' +
      '<dt>Breadth multiplier</dt><dd>' + fmtMult(r.breadth_multiplier) + '</dd>' +
      '<dt>Page recomputation</dt><dd>' + fmtUsd(checked) + ' — ' + match + '</dd>' +
      '</dl>' +
      '<h3>Farm plan</h3><ol class="steps">' + steps + '</ol>' +
      '<p class="note">Implied value is this entry\u2019s own claim from the snapshot\u2019s figures. It is not a prediction that ' +
      esc(r.name) + ' will issue a token, or when. Never pay to claim an airdrop.</p>';
    d.hidden = false;
    d.querySelector('.close').addEventListener('click', closeDetail);
    d.scrollTop = 0;
  }
  function closeDetail() {
    $('drawer').hidden = true;
    state.selected = null;
    if (location.hash.indexOf('#detail/') === 0) history.replaceState(null, '', location.pathname + location.search);
  }

  // ---- live + comps ---------------------------------------------------------
  function renderLive() {
    $('liveRows').innerHTML = live.map(function (p) {
      return '<tr><td><span class="name">' + esc(p.name) + '</span><br><span class="slug">' + esc(p.slug) + '</span></td>' +
        '<td>' + esc(p.category || '—') + '</td>' +
        '<td class="num">' + fmtUsd(p.tvl_usd) + '</td>' +
        '<td class="num">' + fmtUsd(p.mcap_usd) + '</td>' +
        '<td class="num">' + (p.mcap_tvl === null || p.mcap_tvl === undefined ? 'n/a' : '×' + p.mcap_tvl.toFixed(2)) + '</td>' +
        '<td class="num">' + fmtPct(p.change_7d) + '</td></tr>';
    }).join('');
  }
  function renderComps() {
    $('compRows').innerHTML = comps.map(function (c) {
      return '<tr><td>' + esc(c.category) + '</td><td class="num">' + c.tokenized + '</td>' +
        '<td class="num">' + (c.median_mcap_tvl === null ? 'n/a' : '×' + c.median_mcap_tvl.toFixed(2)) + '</td>' +
        '<td class="num"><b>×' + c.multiple.toFixed(2) + '</b></td></tr>';
    }).join('');
  }

  // ---- tabs + events ----------------------------------------------------------
  function setTab(tab) {
    state.tab = tab;
    document.querySelectorAll('.tab').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-tab') === tab); });
    $('view-board').hidden = tab !== 'board';
    $('view-live').hidden = tab !== 'live';
    $('view-method').hidden = tab !== 'method';
    if (tab === 'live') renderLive();
    if (tab === 'method') renderComps();
  }
  document.querySelectorAll('.tab').forEach(function (b) {
    b.addEventListener('click', function () { setTab(b.getAttribute('data-tab')); });
  });
  $('q').addEventListener('input', function (e) { state.q = e.target.value; renderBoard(); });
  $('cat').addEventListener('change', function (e) { state.category = e.target.value; renderBoard(); });
  $('chain').addEventListener('change', function (e) { state.chain = e.target.value; renderBoard(); });
  $('minTvl').addEventListener('change', function (e) { state.minTvl = Number(e.target.value); renderBoard(); });
  $('sort').addEventListener('change', function (e) { state.sort = e.target.value; renderBoard(); });
  $('watchOnly').addEventListener('change', function (e) { state.watchOnly = e.target.checked; renderBoard(); });
  $('rows').addEventListener('click', function (e) {
    var tr = e.target.closest('tr[data-slug]');
    if (tr) openDetail(tr.getAttribute('data-slug'));
  });
  document.querySelectorAll('#boardTable thead th').forEach(function (th) {
    th.addEventListener('click', function () {
      var k = th.getAttribute('data-k');
      if (k === 'tvl' || k === 'growth' || k === 'age' || k === 'rank' || k === 'implied') {
        state.sort = k === 'implied' ? 'implied' : k;
        $('sort').value = state.sort;
        renderBoard();
      }
    });
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeDetail(); });

  // ---- deep links --------------------------------------------------------------
  function readHash() {
    var h = location.hash || '';
    if (h.indexOf('#detail/') === 0) openDetail(decodeURIComponent(h.slice(8)));
    else if (h.indexOf('#filter/') === 0) {
      var cat = decodeURIComponent(h.slice(8));
      if (Array.prototype.some.call($('cat').options, function (o) { return o.value === cat; })) {
        state.category = cat; $('cat').value = cat; renderBoard();
      }
    }
  }
  window.addEventListener('hashchange', readHash);

  // ---- boot ---------------------------------------------------------------------
  renderStats();
  fillSelects();
  renderBoard();
  app.setAttribute('aria-busy', 'false');
  readHash();
})();
