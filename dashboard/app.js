// Token Radar dashboard: renders window.RADAR (written by main.ts)
// with no network. Board, detail, live-token and model views.
(function () {
  var R = window.RADAR || { rows: [], live: [], model: {}, as_of: '', source: '', floor_usd: 0, watchlist_size: 0, board_size: 0 };
  // Each row carries watch: true when its slug is on the snapshot's
  // watchlist — the $50M TVL, no-token floor that the board must cover.
  var $ = function (id) { return document.getElementById(id); };
  function money(n) {
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    return '$' + Math.round(n).toLocaleString();
  }
  function pct(n) { return n === null || n === undefined ? '—' : (n > 0 ? '+' : '') + n.toFixed(1) + '%'; }
  function age(a) { return a === null || a === undefined ? 'unknown' : a + 'd'; }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;'); }

  $('meta').textContent = 'Snapshot ' + R.as_of + ' · ' + R.source + ' · floor $' + (R.floor_usd / 1e6) + 'M TVL · ' + R.board_size + ' pre-token protocols ranked · watchlist ' + R.watchlist_size + ' · model ' + R.model_version;

  var cats = [];
  R.rows.forEach(function (r) { if (r.category && cats.indexOf(r.category) < 0) cats.push(r.category); });
  cats.sort().forEach(function (c) { var o = document.createElement('option'); o.value = c; o.textContent = c; $('cat').appendChild(o); });
  var chains = [];
  R.rows.forEach(function (r) { (r.chains || []).forEach(function (ch) { if (chains.indexOf(ch) < 0) chains.push(ch); }); });
  chains.sort().forEach(function (c) { var o = document.createElement('option'); o.value = c; o.textContent = c; $('chain').appendChild(o); });

  function filtered() {
    var q = $('q').value.trim().toLowerCase();
    var cat = $('cat').value, ch = $('chain').value;
    var w = $('watch').checked, nov = $('novel').checked;
    var rows = R.rows.filter(function (r) {
      if (q && r.name.toLowerCase().indexOf(q) < 0 && r.slug.indexOf(q) < 0) return false;
      if (cat && r.category !== cat) return false;
      if (ch && (r.chains || []).indexOf(ch) < 0) return false;
      if (w && !r.watch) return false;
      if (nov && r.novelty_score < 0.6) return false;
      return true;
    });
    var s = $('sort').value;
    rows.sort(function (a, b) {
      if (s === 'value') return b.implied_value_usd - a.implied_value_usd;
      if (s === 'tvl') return b.tvl_usd - a.tvl_usd;
      if (s === 'growth') return (b.change_7d || 0) - (a.change_7d || 0);
      if (s === 'age') return (b.age_days || 0) - (a.age_days || 0);
      if (s === 'novelty') return b.novelty_score - a.novelty_score;
      return a.rank - b.rank;
    });
    return rows;
  }

  function renderBoard() {
    var rows = filtered();
    $('count').textContent = rows.length + ' of ' + R.rows.length + ' protocols shown';
    var tb = document.querySelector('#board tbody');
    tb.innerHTML = rows.map(function (r) {
      return '<tr data-slug="' + esc(r.slug) + '"><td>' + r.rank + '</td><td><b>' + esc(r.name) + '</b>' + (r.watch ? ' <span class="watch">★ watchlist</span>' : '') + '</td><td>' + esc(r.category || '—') + '</td><td>' + esc((r.chains || []).slice(0, 3).join(', ')) + '</td><td class="num">' + money(r.tvl_usd) + '</td><td class="num">' + pct(r.change_7d) + '</td><td class="num">' + age(r.age_days) + '</td><td class="num">' + r.novelty_score.toFixed(2) + '</td><td class="num"><b>' + money(r.implied_value_usd) + '</b></td></tr>';
    }).join('');
  }

  document.querySelector('#board tbody').addEventListener('click', function (e) {
    var tr = e.target.closest('tr'); if (!tr) return;
    showDetail(tr.getAttribute('data-slug'));
  });

  function showDetail(slug) {
    var r = null;
    R.rows.forEach(function (x) { if (x.slug === slug) r = x; });
    if (!r) return;
    $('panel-board').hidden = true; $('panel-live').hidden = true; $('panel-model').hidden = true; $('panel-detail').hidden = false;
    var m = R.model;
    var mult = r.implied_value_usd / (r.tvl_usd * r.growth_multiplier * r.maturity_multiplier * r.novelty_factor);
    var farm = r.farm_steps || [];
    $('detail').innerHTML =
      '<h2>' + esc(r.name) + ' <span class="badge">rank #' + r.rank + '</span></h2>' +
      '<p>' + esc(r.category || 'Uncategorised') + ' · ' + esc((r.chains || []).join(', ')) + ' · TVL ' + money(r.tvl_usd) + ' · 7d ' + pct(r.change_7d) + ' · age ' + age(r.age_days) + ' · pre-token</p>' +
      '<p class="big">Implied value: <b>' + money(r.implied_value_usd) + '</b></p>' +
      '<div class="arith">implied = TVL × category multiple × growth × maturity × novelty\n' +
      esc(money(r.tvl_usd)) + ' × ' + mult.toFixed(4) + ' × ' + r.growth_multiplier.toFixed(4) + ' × ' + r.maturity_multiplier.toFixed(4) + ' × ' + r.novelty_factor.toFixed(4) + ' = ' + esc(money(r.implied_value_usd)) + '\n' +
      'category multiple ' + mult.toFixed(4) + ' is the median mcap/TVL of live-token peers in ' + esc(r.category || 'this category') + ', shrunk toward the global median (shrink k = ' + m.shrink_k + ')\n' +
      'novelty ' + r.novelty_score.toFixed(2) + ' from the backup rarity algorithm filling the Jev placeholder (70% category log rarity, 20% category+chain log rarity, 10% name distinctiveness) → factor ' + r.novelty_factor.toFixed(2) + ' (floor ' + m.novelty_floor + ', range ' + m.novelty_range + ')' +
      '</div>' +
      '<h3>Farm plan — what to do if a token ever issues</h3><ol>' + farm.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>' +
      '<p class="cost">Costs and times are in each step. This is not a prediction that a token will issue.</p>';
  }

  $('back').addEventListener('click', function () {
    $('panel-detail').hidden = true; $('panel-board').hidden = false;
    document.querySelectorAll('.views button').forEach(function (b) { b.classList.remove('on'); });
    $('view-board').classList.add('on');
  });

  function show(view) {
    $('panel-board').hidden = view !== 'board';
    $('panel-live').hidden = view !== 'live';
    $('panel-model').hidden = view !== 'model';
    $('panel-detail').hidden = true;
    document.querySelectorAll('.views button').forEach(function (b) { b.classList.remove('on'); });
    $('view-' + view).classList.add('on');
  }
  $('view-board').addEventListener('click', function () { show('board'); });
  $('view-live').addEventListener('click', function () { show('live'); });
  $('view-model').addEventListener('click', function () { show('model'); });

  ['q', 'cat', 'chain', 'watch', 'novel', 'sort'].forEach(function (id) {
    $(id).addEventListener('input', renderBoard);
    $(id).addEventListener('change', renderBoard);
  });

  // Live tokens, largest market cap first.
  document.querySelector('#live tbody').innerHTML = R.live.map(function (p) {
    var ratio = p.mcap_usd && p.tvl_usd ? (p.mcap_usd / p.tvl_usd).toFixed(3) : '—';
    return '<tr><td><b>' + esc(p.name) + '</b></td><td>' + esc(p.category || '—') + '</td><td class="num">' + money(p.tvl_usd) + '</td><td class="num">' + money(p.mcap_usd || 0) + '</td><td class="num">' + ratio + '</td></tr>';
  }).join('');

  $('model-text').textContent =
    'implied = tvl_usd × category_multiple × growth_multiplier × maturity_multiplier × novelty_factor\n\n' +
    'category_multiple = median mcap/TVL of live-token protocols in the same category,\n' +
    '  shrunk toward the global median: (n × category median + k × global) / (n + k), k = ' + R.model.shrink_k + '\n' +
    '  live ratios are winsorized at the ' + R.model.winsor_pct + 'th percentile first, and CEX tokens are not pricing peers\n' +
    'growth_multiplier = 1 + clamp(change_7d, ' + R.model.growth_floor + ', ' + R.model.growth_cap + ') / 100 × ' + R.model.growth_weight + '\n' +
    'maturity_multiplier = ' + R.model.maturity_floor + ' + min(age_days, ' + R.model.maturity_days + ') / ' + R.model.maturity_days + ' × ' + R.model.maturity_range + '  (unknown age = ' + R.model.unknown_age_days + ' days)\n' +
    'novelty: the design calls Jev to score how weird the use case is. This static\n' +
    '  entry carries a Jev placeholder; the backup algorithm below fills it when Jev\n' +
    '  credit or service is unavailable.\n' +
    'backup novelty_score = 0.70 × category log rarity + 0.20 × category+first-chain log rarity\n' +
    '  + 0.10 × name distinctiveness, where log rarity = 1 - ln(count) / ln(board size)\n' +
    'novelty_factor = ' + R.model.novelty_floor + ' + ' + R.model.novelty_range + ' × novelty_score  (score 0–1, so the factor runs ' + R.model.novelty_floor + '–' + (R.model.novelty_floor + R.model.novelty_range).toFixed(2) + ')\n\n' +
    'A protocol is rankable when the snapshot records no token for it at all (no market cap,\n' +
    'no CoinGecko id, no symbol), it is not a CEX, and its name carries no version marker.\n' +
    'The watchlist — every protocol at $50M TVL or above with no token — is always ranked.';

  renderBoard();
})();
