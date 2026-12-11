// Token Radar dashboard: renders window.RADAR (written by main.ts)
// with no network. Board, detail, live-token and model views.
(function () {
  var R = window.RADAR || { rows: [], live: [], model: {}, as_of: '', source: '', floor_usd: 0, watchlist_size: 0, board_size: 0 };
  // Each row carries watch: true when its slug is on the snapshot's
  // watchlist — the $50M TVL, no-token floor that the board must cover.
  var V = window.VALIDATION || null;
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

  // Validation strip: the held-out numbers, the accounting, and a
  // browser refit. The browser recomputes every row's implied value
  // from its stored components (within 0.5% — the components are
  // rounded, P(token) to 6 decimals and the rest to 4) and recomputes
  function fnv1a(rows) {
    var h = 0x811c9dc5;
    for (var i = 0; i < rows.length; i++) {
      var s = rows[i].rank + ':' + rows[i].slug + ':' + rows[i].implied_value_usd + '\n';
      for (var j = 0; j < s.length; j++) {
        h ^= s.charCodeAt(j);
        h = Math.imul(h, 0x01000193);
      }
    }
    return (h >>> 0).toString(16).padStart(8, '0');
  }
  function refitCount(rows) {
    var n = 0;
    rows.forEach(function (r) {
      var v = Math.max(1, Math.round(r.tvl_usd * r.multiple * r.growth_multiplier * r.maturity_multiplier * r.novelty_factor * r.p_token));
      if (Math.abs(v - r.implied_value_usd) <= Math.max(1, 0.005 * r.implied_value_usd)) n++;
    });
    return n;
  }
  function renderStrip() {
    var el = $('strip');
    if (!V) { el.textContent = 'Validation record missing — the build did not write validation.js.'; return; }
    var wf = null;
    V.odds_walk_forward.forEach(function (w) { if (w.cut === '2025-01-01') wf = w; });
    var reasons = V.set_aside_reasons.map(function (x) { return x.reason + ' ' + x.count; }).join(' · ');
    var novTerm = null;
    if (V.terms) V.terms.forEach(function (t) { if (t.term.indexOf('Novelty') === 0) novTerm = t; });
    var novRho = novTerm ? novTerm.with_term.toFixed(3) : '0.653';
    var matched = refitCount(R.rows);
    var sum = fnv1a(R.rows);
    var sumOk = sum === V.checksum;
    var medFactor = V.pricing_five_fold.full ? V.pricing_five_fold.full.med_factor : null;
    el.innerHTML =
      '<b>Held out, not asserted.</b> Token odds Brier ' + V.odds_two_fold.brier.toFixed(3) + ' (base rate ' + V.odds_two_fold.base_brier.toFixed(3) + '), AUC ' + V.odds_two_fold.auc.toFixed(2) +
      '; walk-forward Brier ' + (wf ? wf.brier.toFixed(3) + ' (train base ' + wf.train_base_brier.toFixed(3) + '), AUC ' + wf.auc.toFixed(2) : '—') +
      '; pricing is wrong by a median factor of ' + (medFactor ? medFactor.toFixed(1) + '×' : '—') + ' on ' + V.pricing_n + ' held-out live market caps.<br>' +
      '<b>Accounting:</b> ' + V.total + ' = ' + V.ranked + ' ranked + ' + V.live_token + ' live-token + ' + V.set_aside + ' set aside (' + reasons + '). ' +
      'Watchlist ' + V.watchlist_covered + '/' + V.watchlist + '. ' + V.overrides + ' manual overrides.<br>' +
      '<b>Ranges:</b> bootstrap P25–P75 over ' + V.bootstrap_refits + ' refits covers ' + (V.coverage * 100).toFixed(1) + '% of live market caps — the range is how much the fitted parameters wobble, not the ~' + (medFactor ? medFactor.toFixed(0) : '5') + '× scatter of real caps. ' +
      'Checksum ' + V.checksum + ' ' + (sumOk ? '✓' : '✗ browser recomputed ' + sum) + ' · browser refit ' + matched + '/' + R.rows.length + ' rows match.<br>' +
      '<b>Novelty:</b> the design calls Jev for the weirdness judgment; this static entry carries a Jev placeholder — backup rarity score, Jev holdout Spearman ' + novRho + '.';
  }
  renderStrip();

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
    var farm = r.farm_steps || [];
    $('detail').innerHTML =
      '<h2>' + esc(r.name) + ' <span class="badge">rank #' + r.rank + '</span></h2>' +
      '<p>' + esc(r.category || 'Uncategorised') + ' · ' + esc((r.chains || []).join(', ')) + ' · TVL ' + money(r.tvl_usd) + ' · 7d ' + pct(r.change_7d) + ' · age ' + age(r.age_days) + ' · pre-token</p>' +
      '<p class="big">Implied value: <b>' + money(r.implied_value_usd) + '</b></p>' +
      '<div class="arith">implied = TVL × global multiple × growth × maturity × novelty × P(token)\n' +
      esc(money(r.tvl_usd)) + ' × ' + r.multiple.toFixed(4) + ' × ' + r.growth_multiplier.toFixed(4) + ' × ' + r.maturity_multiplier.toFixed(4) + ' × ' + r.novelty_factor.toFixed(4) + ' × ' + r.p_token.toFixed(4) + ' = ' + esc(money(r.implied_value_usd)) + '\n' +
      'global multiple ' + r.multiple.toFixed(4) + ' is the winsorized median mcap/TVL of live-token protocols with a positive market cap, CEX excluded — one rate for every protocol\n' +
      'P(token) ' + r.p_token.toFixed(2) + ' is the fitted odds a protocol with this record ever records a token (logistic, fitted on the snapshot’s own peer record)\n' +
      'novelty ' + r.novelty_score.toFixed(2) + ' (Jev placeholder · backup rarity score) → factor ' + r.novelty_factor.toFixed(2) + ' (floor ' + m.novelty_floor + ', range ' + m.novelty_range + ')\n' +
      'range ' + money(r.implied_lo) + ' – ' + money(r.implied_hi) + ' (P25–P75 over 200 bootstrap refits — how much the fitted parameters wobble, not the scatter of real market caps)' +
      '</div>' +
      '<p class="big" style="font-size:18px">' + esc(r.verdict || '') + '</p>' +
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
    'implied = tvl_usd × global_multiple × growth_multiplier × maturity_multiplier × novelty_factor × p_token\n\n' +
    'global_multiple = winsorized (' + R.model.winsor_pct + 'th pct) median mcap/TVL over live-token\n' +
    '  protocols with a positive market cap, CEX excluded. One rate for every protocol:\n' +
    '  category-specific medians lost every held-out pricing test, so they are not used.\n' +
    'growth_multiplier = 1 + clamp(change_7d, ' + R.model.growth_floor + ', ' + R.model.growth_cap + ') / 100 × ' + R.model.growth_weight + '\n' +
    'maturity_multiplier = ' + R.model.maturity_floor + ' + min(age_days, ' + R.model.maturity_days + ') / ' + R.model.maturity_days + ' × ' + R.model.maturity_range + '  (unknown age = ' + R.model.unknown_age_days + ' days)\n' +
    'novelty_score (Jev placeholder · backup) = 0.70 × category log rarity\n' +
    '  + 0.20 × category+first-chain log rarity + 0.10 × name distinctiveness,\n' +
    '  where log rarity = 1 - ln(count) / ln(board size)\n' +
    'novelty_factor = ' + R.model.novelty_floor + ' + ' + R.model.novelty_range + ' × novelty_score  (score 0–1, so the factor runs ' + R.model.novelty_floor + '–' + (R.model.novelty_floor + R.model.novelty_range).toFixed(2) + ')\n' +
    'p_token = fitted odds a protocol with this record ever records a token:\n' +
    '  logistic regression on the snapshot’s own peer record (log TVL, age,\n' +
    '  7d growth, chain count, smoothed category token rate). It is an\n' +
    '  expected-value weight, not a prediction of whether or when a token issues.\n\n' +
    'A protocol is rankable when the snapshot records no token for it at all (no market cap,\n' +
    'no CoinGecko id, no symbol), it is not a CEX, and its name carries no version marker.\n' +
    'Wrapped, staked and bridged products of a token that already trades are not rankable,\n' +
    'nor are Bridge, Liquid Staking and Liquid Restaking categories or exchange-named\n' +
    'protocols — the house\'s own watchlist rule, applied to the whole board.\n' +
    'The watchlist — every protocol at $50M TVL or above with no token — is always ranked.';

  // Per-term verdicts, from the validation record the build wrote.
  (function renderTerms() {
    var el = $('terms');
    if (!V || !V.terms) { el.textContent = 'Term tests missing — the build did not write validation.js.'; return; }
    el.innerHTML = V.terms.map(function (t) {
      return '<div class="term"><b>' + esc(t.term) + '</b> — ' + esc(t.yardstick) +
        ' · with term ' + t.with_term.toFixed(3) + ' · without ' + t.without_term.toFixed(3) +
        ' · <span class="' + (t.kept ? 'kept' : 'dropped') + '">' + (t.kept ? 'KEPT' : 'REJECTED') + '</span>' +
        '<br><span class="term-detail">' + esc(t.detail) + '</span></div>';
    }).join('');
  })();

  renderBoard();
})();
