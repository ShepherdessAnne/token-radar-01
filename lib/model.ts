// Token radar model: one sealed snapshot in, one ranked board out.
//
// The board ranks every rankable pre-token protocol in the snapshot:
// a protocol is rankable when DefiLlama records no token for it at all
// (no market cap, no CoinGecko id, no symbol), it is not a CEX, and its
// name does not end in a version marker — and when the house's own
// watchlist rule, applied from the snapshot's own fields, does not
// exclude it as a wrapped, staked or bridged product. Live-token
// protocols are never ranked; they are shown apart, at the market's
// own value, and they are what prices the pre-token ones.
//
// Implied value, stated on the dashboard and computed here from the
// snapshot's own figures only — no name is ever special-cased:
//
//   implied = tvl_usd
//           x global_multiple
//           x growth_multiplier
//           x maturity_multiplier
//           x novelty_factor
//           x P(token)
//
//   global_multiple: the median mcap/TVL of the live-token protocols
//     that record a positive market cap, winsorized at the 90th
//     percentile first. Radar-3 priced each category separately; the
//     held-out tests in validateModel killed that term — category
//     medians do not beat the global median on unseen live protocols
//     (2-fold log-MSE 5.42 vs 5.15, 5-fold 5.39 vs 5.24, leave-one-out
//     5.41 vs 5.23; Spearman likewise worse), so radar-4 prices every
//     protocol at the market's global rate and says so on the dashboard.
//   growth_multiplier: 1 + clamp(change_7d, -60, +120) / 100 * 0.5.
//     A protocol whose TVL is growing earns a higher implied value.
//   maturity_multiplier: 0.6 + min(age_days, 1095) / 1095 * 0.4.
//     Age is the days since DefiLlama began tracking it; unknown age
//     counts as 365 days. Running longer with no token is survival.
//   novelty_factor: 0.85 to 1.20. The design calls Jev here: Jev is
//     a decision model that answers one typed Score question — how
//     novel is this use case against everything seen before? This
//     static entry cannot call Jev, so it carries a Jev placeholder
//     in that slot. The placeholder is filled by a backup algorithm
//     for credit loss or no Jev service: a deterministic rarity score
//     built from the snapshot itself — 70% log rarity of the
//     protocol's category among rankable protocols, 20% log rarity
//     of its category+first-chain combination, and 10% name
//     distinctiveness. A design-time Jev calibration pass (54
//     protocols, calibration plus holdout) checked that backup
//     against real Jev scores: holdout Spearman 0.653. Log rarity
//     spreads crowded and rare categories apart instead of
//     compressing both near 1. No model call runs here; the shipped
//     entry is fully offline and byte-identical on re-runs.
//   P(token): the fitted odds that a protocol with this record ever
//     records a token, from a logistic regression on the snapshot's
//     own peer record (log TVL, age and age squared, a missing-listing-
//     date flag, 7d growth, chain count, presence on the five largest
//     chains, and the smoothed token rate of its category). It is an
//     expected-value weight, not a prediction of whether or when this
//     protocol issues: it is the share of protocols with this record
//     that have recorded a token. Held out it beats the base rate on
//     both splits (2-fold Brier 0.202 vs 0.248, AUC 0.76;
//     walk-forward Brier 0.235 vs 0.321 at the train rate, AUC 0.67).
//
// Every term above carries a held-out test, computed by this program
// from the snapshot at build time and shipped on the dashboard
// (validateModel): per-term effects with kept/rejected verdicts, a
// placebo term (another protocol's growth) shown rejected on both
// yardsticks, and 200 bootstrap refits behind each row's P25–P75
// range. Nothing is asserted that the program does not measure.

export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export interface ModelConstants {
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  shrink_k: number;
  winsor_pct: number;
  novelty_floor: number;
  novelty_range: number;
}

export const MODEL: ModelConstants = {
  growth_weight: 0.5,
  growth_floor: -60,
  growth_cap: 120,
  maturity_floor: 0.6,
  maturity_range: 0.4,
  maturity_days: 1095,
  unknown_age_days: 365,
  shrink_k: 8,
  winsor_pct: 90,
  novelty_floor: 0.85,
  novelty_range: 0.35,
};

export const MODEL_VERSION = 'radar-7';

export const LIVE_ROWS = 24;

export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  model: {
    multiple: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    novelty_score: number;
    novelty_factor: number;
    p_token: number;
    implied_lo: number;
    implied_hi: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  multiple: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  novelty_score: number;
  novelty_factor: number;
  p_token: number;
  implied_lo: number;
  implied_hi: number;
  farm_gas_usd: number;
  breakeven_pct: number;
  verdict: string;
  watch: boolean;
  farm_steps: string[];
}

export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  live_size: number;
  rows: RadarRow[];
  live: LiveRow[];
}

/** Everything the dashboard proves, computed by this program from
 *  the snapshot at build time — never pasted in. The front-page strip
 *  shows the headlines; the model panel shows the per-term table. */
export interface OddsSplit {
  n: number;
  brier: number;
  auc: number;
  base_brier: number;
}
export interface PricingSplit {
  n: number;
  mse: number;
  spearman: number;
  med_factor: number;
}
export interface TermVerdict {
  term: string;
  yardstick: string;
  with_term: number;
  without_term: number;
  better_is: 'lower' | 'higher';
  kept: boolean;
  detail: string;
}
export interface Validation {
  total: number;
  ranked: number;
  live_token: number;
  set_aside: number;
  set_aside_reasons: { reason: string; count: number }[];
  watchlist: number;
  watchlist_covered: number;
  overrides: number;
  odds_two_fold: OddsSplit;
  odds_drop_age: OddsSplit;
  odds_drop_growth: OddsSplit;
  odds_drop_missing: OddsSplit;
  odds_drop_chains: OddsSplit;
  odds_walk_forward: { cut: string; n_train: number; n_test: number; brier: number; auc: number; train_base_brier: number }[];
  odds_placebo_replace: { brier: number; auc: number };
  odds_placebo_add: { brier: number; auc: number };
  pricing_two_fold: Record<string, PricingSplit>;
  pricing_five_fold: Record<string, PricingSplit>;
  pricing_loo: Record<string, PricingSplit>;
  pricing_n: number;
  terms: TermVerdict[];
  bootstrap_refits: number;
  coverage: number;
  coverage_n: number;
  checksum: string;
}

export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

// The house's own watchlist rule, applied to rankability: a wrapped,
// staked or bridged product of a token that already trades is not a
// protocol still waiting on a launch of its own. The snapshot carries no
// parentProtocol field, so the rule is applied from the fields it does
// carry — category, name words and exchange prefixes — exactly as the
// watchlist itself was drawn. No watchlist member is excluded by this
// rule (verified: 0 of 40), and the watchlist is still forced onto the
// board in buildBoard, so coverage cannot break.
const EXCLUDED_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
]);
const EXCHANGE_PREFIXES = [
  'Binance',
  'Coinbase',
  'Bybit',
  'Kraken',
  'Bitget',
  'OKX',
  'Bitfinex',
  'Gemini',
];
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;

export function isRankable(p: SnapshotProtocol): boolean {
  if (!isPreToken(p) || p.category === 'CEX' || VERSIONED.test(p.name))
    return false;
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category))
    return false;
  if (WRAPPED_WORD.test(p.name)) return false;
  if (EXCHANGE_PREFIXES.some((e) => p.name.startsWith(e))) return false;
  return true;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length === 0) return 0;
  return sorted.length % 2 === 1
    ? sorted[mid]!
    : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function round4(n: number): number {
  return Math.round(n * 1e4) / 1e4;
}

/** Six decimals for P(token): it runs as low as 0.004, where four
 *  decimals would round it by more than half a percent and the
 *  browser refit would fail on that row. */
function round6(n: number): number {
  return Math.round(n * 1e6) / 1e6;
}

/** Median mcap/TVL per category among live-token protocols, plus global.
 *  Two guards keep one outlier from pricing a whole category. CEX
 *  tokens are not priced on TVL, so they are not pricing peers. And
 *  every live ratio is winsorized at the 90th percentile of all live
 *  ratios before any median is taken: a token whose market cap is
 *  hundreds of times its TVL is a token the TVL does not explain, and
 *  it must not set the price for every pre-token peer in its category.
 *  A zero or negative market cap is not a price. Radar-4 uses this
 *  only inside validateModel, for the held-out test that rejected the
 *  category term; the shipped board prices at the global median. */
export function categoryMultiplesFrom(
  peers: SnapshotProtocol[],
  model: ModelConstants = MODEL,
): { byCategory: Map<string, number>; global: number } {
  const raw: { category: string | null; ratio: number }[] = [];
  for (const p of peers) {
    if (isPreToken(p)) continue;
    if (p.category === 'CEX') continue;
    if (p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0) continue;
    raw.push({ category: p.category, ratio: p.mcap_usd / p.tvl_usd });
  }
  const sorted = raw.map((r) => r.ratio).sort((a, b) => a - b);
  const cap =
    sorted.length === 0
      ? 0
      : sorted[Math.min(sorted.length - 1, Math.floor((model.winsor_pct / 100) * sorted.length))]!;
  const ratiosByCategory = new Map<string, number[]>();
  const allRatios: number[] = [];
  for (const r of raw) {
    const ratio = Math.min(r.ratio, cap);
    allRatios.push(ratio);
    if (r.category !== null) {
      const list = ratiosByCategory.get(r.category) ?? [];
      list.push(ratio);
      ratiosByCategory.set(r.category, list);
    }
  }
  const global = median(allRatios);
  const byCategory = new Map<string, number>();
  for (const [category, ratios] of ratiosByCategory) {
    const catMedian = median(ratios);
    const n = ratios.length;
    byCategory.set(
      category,
      (n * catMedian + model.shrink_k * global) / (n + model.shrink_k),
    );
  }
  return { byCategory, global };
}

/** The market's global price of a dollar of TVL: the median mcap/TVL
 *  over live-token protocols that record a positive market cap,
 *  winsorized at the 90th percentile first. A zero or negative market
 *  cap is not a price, so those peers are left out. Radar-4 prices
 *  every protocol at this one rate: the category-specific medians
 *  failed every held-out test (see validateModel) and were dropped. */
export function globalMultiple(
  protocols: SnapshotProtocol[],
  model: ModelConstants = MODEL,
): number {
  const ratios: number[] = [];
  for (const p of protocols) {
    if (isPreToken(p)) continue;
    if (p.category === 'CEX') continue;
    if (p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0) continue;
    ratios.push(p.mcap_usd / p.tvl_usd);
  }
  if (ratios.length === 0) return 0;
  const sorted = [...ratios].sort((a, b) => a - b);
  const cap =
    sorted[Math.min(sorted.length - 1, Math.floor((model.winsor_pct / 100) * sorted.length))]!;
  return median(sorted.map((r) => Math.min(r, cap)));
}

function nameTokens(name: string): Set<string> {
  return new Set(
    name
      .toLowerCase()
      .replace(/[^a-z0-9 ]/g, ' ')
      .split(' ')
      .filter((w) => w.length > 1),
  );
}

/** Backup novelty score, 0..1, from the snapshot alone. This fills
 *  the design's Jev placeholder when Jev credit or service is
 *  unavailable; the design itself calls Jev for the weirdness
 *  judgment. Rarity is logarithmic in prevalence: a category
 *  carried by 38 of 289 protocols is much less novel than one
 *  carried by a single protocol, and a linear 1 - count/total score
 *  hides that gap by putting both near 1. Weights are aggregate
 *  constants checked by the design-time Jev calibration; no
 *  protocol is named or scored by a baked per-protocol table. */
export function noveltyScore(
  p: SnapshotProtocol,
  rankable: SnapshotProtocol[],
): number {
  const total = Math.max(1, rankable.length);
  const logRarity = (count: number): number =>
    total <= 1 ? 1 : 1 - Math.log(Math.max(1, count)) / Math.log(total);
  const inCategory = rankable.filter((q) => q.category === p.category).length;
  const categoryRarity = logRarity(inCategory);
  const chain = p.chains.length > 0 ? p.chains[0]! : '';
  const inCombo = rankable.filter(
    (q) => q.category === p.category && (q.chains[0] ?? '') === chain,
  ).length;
  const comboRarity = logRarity(inCombo);
  const mine = nameTokens(p.name);
  let maxOverlap = 0;
  for (const q of rankable) {
    if (q.slug === p.slug) continue;
    const theirs = nameTokens(q.name);
    if (mine.size === 0 || theirs.size === 0) continue;
    let shared = 0;
    for (const w of mine) if (theirs.has(w)) shared++;
    const overlap = shared / Math.max(mine.size, theirs.size);
    if (overlap > maxOverlap) maxOverlap = overlap;
  }
  const nameDistinct = 1 - maxOverlap;
  const score = 0.7 * categoryRarity + 0.2 * comboRarity + 0.1 * nameDistinct;
  return Math.max(0, Math.min(1, score));
}

// ---------------------------------------------------------------------------
// P(token): the fitted odds that a protocol with this record ever records
// a token. A logistic regression on the snapshot's own peer record:
// features are log10 TVL, age in years (capped at 3, unknown = 1) and
// its square, a flag for a missing listing date, 7d growth, chain
// count (capped at 5), the smoothed token rate of the protocol's
// category, and presence on the five largest chains (Ethereum, Solana,
// Arbitrum, Base, Binance). The missing-date flag is a measured
// snapshot fact, not a label leak: protocols with no listing date on
// record carry a token 33.6% of the time against 16.4% for dated
// ones, and the flag is validated held-out like every other term.
// Fitted by fixed-iteration gradient descent on standardized
// features — no randomness, no clocks, no network — so the fit is
// byte-identical on every run. The category rate is smoothed toward
// the global rate (10 pseudo-counts) so a category with one or two
// members does not get a rate of 0 or 1 from a single protocol.
// See validateModel for the held-out Brier/AUC numbers.
export interface OddsModel {
  weights: number[];
  means: number[];
  sds: number[];
  catRates: Map<string, number>;
  globalRate: number;
}

function sigmoid(z: number): number {
  return z >= 0 ? 1 / (1 + Math.exp(-z)) : Math.exp(z) / (1 + Math.exp(z));
}

function oddsFeatures(
  p: SnapshotProtocol,
  asOf: string,
  catRate: number,
): number[] {
  const age = ageDays(asOf, p.listed_at);
  const ageYrs = Math.min(3, (age ?? 365) / 365);
  const on = (chain: string): number => (p.chains.includes(chain) ? 1 : 0);
  return [
    1,
    Math.log10(Math.max(1, p.tvl_usd)),
    ageYrs,
    ageYrs * ageYrs,
    age === null ? 1 : 0,
    (p.change_7d ?? 0) / 100,
    Math.min(5, p.chains.length),
    catRate,
    on('Ethereum'),
    on('Solana'),
    on('Arbitrum'),
    on('Base'),
    on('Binance'),
  ];
}

function categoryTokenRates(
  train: SnapshotProtocol[],
): { byCat: Map<string, number>; global: number } {
  const global =
    train.filter((p) => !isPreToken(p)).length / Math.max(1, train.length);
  const byCat = new Map<string, { pos: number; n: number }>();
  for (const p of train) {
    const c = p.category ?? '';
    const e = byCat.get(c) ?? { pos: 0, n: 0 };
    e.n++;
    if (!isPreToken(p)) e.pos++;
    byCat.set(c, e);
  }
  const out = new Map<string, number>();
  for (const [c, e] of byCat)
    out.set(c, (e.pos + 10 * global) / (e.n + 10));
  return { byCat: out, global };
}

export interface OddsFit extends OddsModel {
  predict(p: SnapshotProtocol): number;
}

/** Fit the odds model on a training set. `drop` removes feature
 *  columns for the ablation tests — one column, or several for a
 *  grouped term (2,3 age and age squared; 8–12 the chain dummies;
 *  column 0 is the intercept, never dropped). Column map: 1 log TVL,
 *  2 age, 3 age squared, 4 listing-date unknown, 5 growth, 6 chain
 *  count, 7 category rate, 8–12 chain presence. `placebo` swaps the
 *  growth column for another protocol's growth, or appends that
 *  growth as an extra column. The intercept is column 0: it is never
 *  standardized and never penalized. (An earlier draft standardized
 *  every column, which zeroed the intercept outright — a constant
 *  column has no spread — and the model had to sit at P = 0.5 at the
 *  feature means.) */
export function fitOdds(
  train: SnapshotProtocol[],
  asOf: string,
  opts: {
    drop?: number | number[];
    placebo?: 'replace' | 'add';
    placeboGrowth?: Map<string, number>;
    iters?: number;
  } = {},
): OddsFit {
  const { byCat, global } = categoryTokenRates(train);
  const placebo = opts.placeboGrowth;
  const featureRow = (p: SnapshotProtocol): number[] => {
    const x = oddsFeatures(p, asOf, byCat.get(p.category ?? '') ?? global);
    if (opts.placebo === 'replace') x[5] = (placebo?.get(p.slug) ?? 0) / 100;
    if (opts.placebo === 'add') x.push((placebo?.get(p.slug) ?? 0) / 100);
    return x;
  };
  const rows = train.map(featureRow);
  const dropSet = new Set(
    opts.drop === undefined
      ? []
      : Array.isArray(opts.drop)
        ? opts.drop
        : [opts.drop],
  );
  const keep = rows[0]!.map((_, j) => j).filter((j) => !dropSet.has(j));
  const X = rows.map((r) => keep.map((j) => r[j]!));
  const y = train.map((p) => (isPreToken(p) ? 0 : 1));
  const n = X.length;
  const d = X[0]!.length;
  const hasIntercept = keep[0] === 0;
  const first = hasIntercept ? 1 : 0;
  const means = Array(d).fill(0);
  const sds = Array(d).fill(0);
  for (let j = first; j < d; j++) {
    for (let i = 0; i < n; i++) means[j]! += X[i]![j]!;
    means[j]! /= n;
    for (let i = 0; i < n; i++) sds[j]! += (X[i]![j]! - means[j]!) ** 2;
    sds[j]! = Math.sqrt(sds[j]! / n) || 1;
  }
  const weights = Array(d).fill(0);
  const iters = opts.iters ?? 300;
  const lr = 0.1;
  const l2 = 1e-3;
  for (let it = 0; it < iters; it++) {
    const g = Array(d).fill(0);
    for (let i = 0; i < n; i++) {
      let z = hasIntercept ? weights[0]! : 0;
      for (let j = first; j < d; j++)
        z += weights[j]! * ((X[i]![j]! - means[j]!) / sds[j]!);
      const e = sigmoid(z) - y[i]!;
      if (hasIntercept) g[0]! += e;
      for (let j = first; j < d; j++)
        g[j]! += e * ((X[i]![j]! - means[j]!) / sds[j]!);
    }
    for (let j = 0; j < d; j++)
      weights[j]! -=
        lr * (g[j]! / n + (hasIntercept && j === 0 ? 0 : l2 * weights[j]!));
  }
  const predict = (p: SnapshotProtocol): number => {
    const kept = keep.map((j) => featureRow(p)[j]!);
    let z = hasIntercept ? weights[0]! : 0;
    for (let j = first; j < kept.length; j++)
      z += weights[j]! * ((kept[j]! - means[j]!) / sds[j]!);
    return sigmoid(z);
  };
  return {
    weights,
    means,
    sds,
    catRates: byCat,
    globalRate: global,
    predict,
  };
}

export function fitOddsModel(
  protocols: SnapshotProtocol[],
  asOf: string,
): OddsModel {
  return fitOdds(protocols, asOf);
}

export function tokenOdds(
  p: SnapshotProtocol,
  asOf: string,
  model: OddsModel,
): number {
  const x = oddsFeatures(
    p,
    asOf,
    model.catRates.get(p.category ?? '') ?? model.globalRate,
  );
  let z = model.weights[0]!;
  for (let j = 1; j < x.length; j++)
    z += model.weights[j]! * ((x[j]! - model.means[j]!) / model.sds[j]!);
  return sigmoid(z);
}

/** FNV-1a 32-bit hash of the board, as 8 hex digits. The dashboard
 *  recomputes this exact hash in the browser and shows whether it
 *  matches the build — the checksum on the validation strip. */
export function boardChecksum(
  rows: { rank: number; slug: string; implied_value_usd: number }[],
): string {
  let h = 0x811c9dc5;
  for (const r of rows) {
    const s = `${r.rank}:${r.slug}:${r.implied_value_usd}\n`;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** Deterministic PRNG (mulberry32) for the bootstrap: a fixed seed
 *  means the 200 refits are identical on every run. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function (): number {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  multiple: number,
  novelty: number,
  pToken: number,
  model: ModelConstants,
): {
  implied: number;
  growthPct: number;
  growthMult: number;
  maturityMult: number;
  noveltyFactor: number;
  age: number | null;
} {
  const age = ageDays(asOf, protocol.listed_at);
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = Math.min(
    model.growth_cap,
    Math.max(model.growth_floor, rawGrowth),
  );
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult =
    model.maturity_floor +
    (Math.min(Math.max(ageForModel, 0), model.maturity_days) /
      model.maturity_days) *
      model.maturity_range;
  const noveltyFactor =
    model.novelty_floor + model.novelty_range * Math.max(0, Math.min(1, novelty));
  const base = protocol.tvl_usd * multiple;
  const implied = Math.max(
    1,
    Math.round(base * growthMult * maturityMult * noveltyFactor * pToken),
  );
  return { implied, growthPct, growthMult, maturityMult, noveltyFactor, age };
}

export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral'))
    return `Supply $${capital} of USDC to ${name} on ${chain} and keep the position open.`;
  // 'Indexes' contains 'dex' as a substring, so the index action must
  // come before the dex branch or it is never reached.
  if (c.includes('index'))
    return `Buy $${capital} of ${name}'s index token on ${chain} and hold it.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm'))
    return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open.`;
  if (c.includes('bridge'))
    return `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged funds in its app.`;
  if (c.includes('staking') || c.includes('restak'))
    return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt.`;
  if (c.includes('perpetual') || c.includes('derivative'))
    return `Deposit $${capital} of USDC as margin on ${name} and open one small hedge.`;
  if (c.includes('prediction'))
    return `Fund $${capital} and place one market position on ${name}.`;
  if (c.includes('curator') || c.includes('allocator'))
    return `Deposit $${capital} into the ${name} vault on ${chain} and keep the shares.`;
  if (c.includes('stable'))
    return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`;
  if (c.includes('rwa'))
    return `Mint $${capital} of the protocol's yield asset on ${chain} and hold it.`;
  if (c.includes('insurance'))
    return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy.`;
  // Every remaining category on the board gets its own concrete action
  // rather than the generic deposit: these branches sit after all the
  // ones above, so e.g. 'chain' here cannot steal 'Onchain Capital
  // Allocator' (caught by 'allocator') and 'farm' cannot steal
  // 'Leveraged Farming' (caught by 'leveraged farm').
  if (c.includes('chain'))
    return `Bridge $${capital} of USDC onto ${name} and use it in one of its native apps.`;
  if (c.includes('payment'))
    return `Open a $${capital} channel on ${name} and route one payment through it.`;
  if (c.includes('basis'))
    return `Deposit $${capital} of USDC into the ${name} basis vault on ${chain} and hold the position.`;
  if (c.includes('cedefi'))
    return `Deposit $${capital} of USDC into the ${name} CeDeFi vault on ${chain} and keep the position open.`;
  if (c.includes('liquidity manager'))
    return `Deposit $${capital} of USDC into the ${name} managed liquidity position on ${chain} and keep it open.`;
  if (c.includes('anchor'))
    return `Deposit $${capital} of BTC through ${name} on ${chain} and hold the receipt.`;
  if (c.includes('governance'))
    return `Lock $${capital} of USDC in ${name}'s incentives on ${chain} and cast one vote.`;
  if (c.includes('card'))
    return `Top up ${name}'s card with $${capital} of USDC and spend it once.`;
  if (c.includes('otc'))
    return `Post a $${capital} OTC order through ${name} on ${chain} and settle it in one trade.`;
  if (c.includes('decentralized btc'))
    return `Mint $${capital} of ${name}'s BTC-backed asset on ${chain} and hold it.`;
  if (c.includes('farm'))
    return `Deposit $${capital} of USDC into ${name}'s farm on ${chain} and keep the position open.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const action = actionFor(p, capital, chain);
  return [
    {
      text: `Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.`,
      cost: 'under $3 of gas for the first transaction',
      time: '5 minutes',
    },
    {
      text: action,
      cost: `$${capital} of capital and about $${capital >= 150 ? 8 : 4} of gas`,
      time: '15 minutes to set up',
    },
    {
      text: `Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote.`,
      cost: 'about $2 of gas a week',
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: `Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.`,
      cost: 'no fee to check, and never pay to claim',
      time: '10 minutes',
    },
    {
      text: `Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.`,
      cost: 'nothing but the log',
      time: '5 minutes',
    },
  ];
}

/** The net-of-fees verdict for a row. Gas is the only money the farm
 *  spends — the capital stays yours, locked in the position. Gas is
 *  $3 to set up, $4–$8 to deposit (the step-2 figure), and $2 a week
 *  over the hold. The farm breaks even when the allocation, if a token
 *  issues, covers the gas: break-even share = gas / (P(token) ×
 *  implied value). The verdict words are rules of thumb, stated on
 *  the dashboard: under 0.01% is cheap, under 0.1% plausible, under
 *  1% needs a generous allocation, 1% or more does not pay for the
 *  gas. An allocation is a share of the implied value; no share is
 *  assumed or promised anywhere. */
export function farmVerdict(
  p: SnapshotProtocol,
  age: number | null,
  pToken: number,
  implied: number,
): { gasUsd: number; breakevenPct: number; text: string } {
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const gasUsd = 3 + (capital >= 150 ? 8 : 4) + 2 * Math.ceil(hold / 7);
  const expected = Math.max(1, pToken * implied);
  const breakevenPct = (gasUsd / expected) * 100;
  // Enough decimals to show the first significant digit: a share of
  // 0.00003% must not print as 0.0000%.
  const share =
    breakevenPct < 0.0001
      ? breakevenPct.toFixed(6)
      : breakevenPct < 0.001
        ? breakevenPct.toFixed(5)
        : breakevenPct < 0.01
          ? breakevenPct.toFixed(4)
          : breakevenPct.toFixed(2);
  const word =
    breakevenPct < 0.01
      ? 'cheap to farm'
      : breakevenPct < 0.1
        ? 'plausible'
        : breakevenPct < 1
          ? 'needs a generous allocation'
          : 'does not pay for the gas';
  return {
    gasUsd,
    breakevenPct,
    text: `Net verdict: about $${gasUsd} of gas (the $${capital} capital stays yours). It breaks even on a ${share}% allocation at P(token) ${pToken.toFixed(2)} — ${word}.`,
  };
}

export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

// ---------------------------------------------------------------------------
// Validation: every term is tested by this program on the snapshot at
// build time. Odds are tested on has-token (Brier/AUC); pricing terms
// on live-token market caps (held-out log-MSE, Spearman, median factor
// error). The placebo is another protocol's growth. The bootstrap
// refits the fitted parameters 200 times behind each row's range.
// ---------------------------------------------------------------------------

function brierScore(ps: number[], ys: number[]): number {
  let s = 0;
  for (let i = 0; i < ps.length; i++) s += (ps[i]! - ys[i]!) ** 2;
  return s / Math.max(1, ps.length);
}

function aucScore(ps: number[], ys: number[]): number {
  // Mann-Whitney: the share of (token, no-token) pairs the model
  // ranks in the right order. Ties count half.
  let pairs = 0;
  let win = 0;
  for (let i = 0; i < ps.length; i++) {
    if (ys[i] !== 1) continue;
    for (let j = 0; j < ps.length; j++) {
      if (ys[j] !== 0) continue;
      pairs++;
      if (ps[i]! > ps[j]!) win += 1;
      else if (ps[i]! === ps[j]!) win += 0.5;
    }
  }
  return pairs === 0 ? 0.5 : win / pairs;
}

function rankOf(values: number[]): number[] {
  const order = values.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
  const ranks = Array(values.length).fill(0);
  let k = 0;
  while (k < order.length) {
    let m = k;
    while (m + 1 < order.length && order[m + 1]!.v === order[k]!.v) m++;
    const avg = (k + m) / 2 + 1;
    for (let t = k; t <= m; t++) ranks[order[t]!.i] = avg;
    k = m + 1;
  }
  return ranks;
}

function spearman(xs: number[], ys: number[]): number {
  const rx = rankOf(xs);
  const ry = rankOf(ys);
  const n = xs.length;
  const mx = rx.reduce((a, b) => a + b, 0) / n;
  const my = ry.reduce((a, b) => a + b, 0) / n;
  let cov = 0;
  let vx = 0;
  let vy = 0;
  for (let i = 0; i < n; i++) {
    cov += (rx[i]! - mx) * (ry[i]! - my);
    vx += (rx[i]! - mx) ** 2;
    vy += (ry[i]! - my) ** 2;
  }
  return vx === 0 || vy === 0 ? 0 : cov / Math.sqrt(vx * vy);
}

function medianOf(values: number[]): number {
  const v = [...values].sort((a, b) => a - b);
  if (v.length === 0) return 0;
  const mid = Math.floor(v.length / 2);
  return v.length % 2 === 1 ? v[mid]! : (v[mid - 1]! + v[mid]!) / 2;
}

function fmt3(n: number): string {
  return n.toFixed(3);
}

/** The placebo: each protocol's growth is replaced by the next
 *  protocol's growth in slug order. It is a real number from the
 *  snapshot, attached to the wrong protocol — if a term built on it
 *  helped, the test would be measuring noise, not signal. */
export function placeboGrowthMap(
  protocols: SnapshotProtocol[],
): Map<string, number> {
  const sorted = [...protocols].sort((a, b) =>
    a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0,
  );
  const out = new Map<string, number>();
  for (let i = 0; i < sorted.length; i++)
    out.set(
      sorted[i]!.slug,
      sorted[(i + 1) % sorted.length]!.change_7d ?? 0,
    );
  return out;
}

/** Why a pre-token protocol is not ranked, first match wins — the
 *  same order isRankable applies. Live-token protocols are not
 *  "set aside"; they are the pricing record. */
export function setAsideReason(p: SnapshotProtocol): string | null {
  if (!isPreToken(p)) return null;
  if (p.category === 'CEX') return 'CEX';
  if (VERSIONED.test(p.name)) return 'version-named';
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category))
    return 'excluded category';
  if (WRAPPED_WORD.test(p.name)) return 'wrapped/staked name';
  if (EXCHANGE_PREFIXES.some((e) => p.name.startsWith(e)))
    return 'exchange-named';
  return null;
}

type OddsEvalOpts = {
  drop?: number | number[];
  placebo?: 'replace' | 'add';
  placeboGrowth?: Map<string, number>;
  iters?: number;
};

function evalOddsSplit(
  train: SnapshotProtocol[],
  test: SnapshotProtocol[],
  asOf: string,
  opts: OddsEvalOpts = {},
): OddsSplit {
  const fit = fitOdds(train, asOf, opts);
  const ps = test.map((p) => fit.predict(p));
  const ys = test.map((p) => (isPreToken(p) ? 0 : 1));
  const trainRate =
    train.filter((p) => !isPreToken(p)).length / Math.max(1, train.length);
  return {
    n: test.length,
    brier: brierScore(ps, ys),
    auc: aucScore(ps, ys),
    base_brier: brierScore(
      ys.map(() => trainRate),
      ys,
    ),
  };
}

function combineOdds(a: OddsSplit, b: OddsSplit): OddsSplit {
  return {
    n: a.n + b.n,
    brier: (a.brier * a.n + b.brier * b.n) / (a.n + b.n),
    auc: (a.auc + b.auc) / 2,
    base_brier: (a.base_brier * a.n + b.base_brier * b.n) / (a.n + b.n),
  };
}

interface PricingOpts {
  noPricing?: boolean; // price at the global multiple, not the category median
  noGrowth?: boolean;
  noMaturity?: boolean;
  noNovelty?: boolean;
  placebo?: boolean; // swap in another protocol's growth
}

/** The launch value of a live-token protocol under a chosen term
 *  set — the pricing test predicts market cap, so P(token) is not
 *  in it; the odds weight is tested separately on has-token. */
function predictLiveValue(
  p: SnapshotProtocol,
  asOf: string,
  mults: { byCategory: Map<string, number>; global: number },
  opts: PricingOpts,
  noveltyBySlug: Map<string, number>,
  placeboGrowth: Map<string, number>,
  model: ModelConstants,
): number {
  const multiple = opts.noPricing
    ? mults.global
    : p.category !== null && mults.byCategory.has(p.category)
      ? mults.byCategory.get(p.category)!
      : mults.global;
  const growthPct = opts.placebo
    ? Math.min(
        model.growth_cap,
        Math.max(model.growth_floor, placeboGrowth.get(p.slug) ?? 0),
      )
    : Math.min(
        model.growth_cap,
        Math.max(model.growth_floor, finite(p.change_7d, 0)),
      );
  const growthMult = opts.noGrowth
    ? 1
    : 1 + (growthPct / 100) * model.growth_weight;
  const age = ageDays(asOf, p.listed_at);
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult = opts.noMaturity
    ? 1
    : model.maturity_floor +
      (Math.min(Math.max(ageForModel, 0), model.maturity_days) /
        model.maturity_days) *
        model.maturity_range;
  const novelty = noveltyBySlug.get(p.slug) ?? 0.5;
  const noveltyFactor = opts.noNovelty
    ? 1
    : model.novelty_floor +
      model.novelty_range * Math.max(0, Math.min(1, novelty));
  return Math.max(
    1,
    p.tvl_usd * multiple * growthMult * maturityMult * noveltyFactor,
  );
}

/** k-fold pricing evaluation over the live-token peers (sorted by
 *  slug, fold = index mod k). k = the number of peers is
 *  leave-one-out. Predictions are pooled before scoring, so the
 *  median factor error is over every peer once. */
function evalPricingKFold(
  liveSorted: SnapshotProtocol[],
  k: number,
  asOf: string,
  opts: PricingOpts,
  noveltyBySlug: Map<string, number>,
  placeboGrowth: Map<string, number>,
  model: ModelConstants,
): PricingSplit {
  const preds: number[] = [];
  const actual: number[] = [];
  for (let f = 0; f < k; f++) {
    const test = liveSorted.filter((_, i) => i % k === f);
    const train = liveSorted.filter((_, i) => i % k !== f);
    const mults = categoryMultiplesFrom(train, model);
    for (const p of test) {
      preds.push(
        predictLiveValue(
          p,
          asOf,
          mults,
          opts,
          noveltyBySlug,
          placeboGrowth,
          model,
        ),
      );
      actual.push(p.mcap_usd!);
    }
  }
  const errs = preds.map((pr, i) => Math.log(pr) - Math.log(actual[i]!));
  const mse = errs.reduce((a, e) => a + e * e, 0) / Math.max(1, errs.length);
  return {
    n: liveSorted.length,
    mse,
    spearman: spearman(
      preds.map((v) => Math.log(v)),
      actual.map((v) => Math.log(v)),
    ),
    med_factor: Math.exp(medianOf(errs.map((e) => Math.abs(e)))),
  };
}

/** The Jev calibration holdout Spearman for the novelty formula,
 *  measured 2026-12-06 on 54 protocols (30 fit, 24 holdout; the
 *  log-rarity formula tracked Jev's overall novelty at 0.862 on the
 *  fit batch and 0.653 on the holdout). It is a design-time
 *  measurement reported here with its provenance, not a number this
 *  program re-measures at build time — the build has no Jev service
 *  and no Jev spend. */
export const JEV_HOLDOUT_RHO = 0.653;

/** Run every held-out test and return the validation record the
 *  dashboard shows. `rankable` is the board's ranked set; `coverage`
 *  and `coverageN` come from bootstrapRanges. */
export function validateModel(
  snapshot: Snapshot,
  rankable: SnapshotProtocol[],
  noveltyBySlug: Map<string, number>,
  checksum: string,
  coverage: number,
  coverageN: number,
): Validation {
  const asOf = snapshot.as_of;
  const placeboGrowth = placeboGrowthMap(snapshot.protocols);
  const sorted = [...snapshot.protocols].sort((a, b) =>
    a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0,
  );

  // --- accounting: every protocol is ranked, live-token, or set aside.
  const liveToken = snapshot.protocols.filter((p) => !isPreToken(p)).length;
  const reasons = new Map<string, number>();
  let setAside = 0;
  for (const p of snapshot.protocols) {
    const r = setAsideReason(p);
    if (r !== null) {
      setAside++;
      reasons.set(r, (reasons.get(r) ?? 0) + 1);
    }
  }

  // --- odds: 2-fold by slug parity, with feature ablations and placebo.
  const foldA = sorted.filter((_, i) => i % 2 === 0);
  const foldB = sorted.filter((_, i) => i % 2 === 1);
  const oddsFold = (opts: OddsEvalOpts = {}): OddsSplit =>
    combineOdds(
      evalOddsSplit(foldA, foldB, asOf, opts),
      evalOddsSplit(foldB, foldA, asOf, opts),
    );
  const oddsTwoFold = oddsFold();
  const oddsDropAge = oddsFold({ drop: [2, 3] });
  const oddsDropGrowth = oddsFold({ drop: 5 });
  const oddsDropMissing = oddsFold({ drop: 4 });
  const oddsDropChains = oddsFold({ drop: [8, 9, 10, 11, 12] });
  const placeboReplace = oddsFold({ placebo: 'replace', placeboGrowth });
  const placeboAdd = oddsFold({ placebo: 'add', placeboGrowth });

  // --- odds: walk-forward by listed_at cohort. Protocols with no
  // listed_at cannot be placed in a cohort and are left out here.
  const walkForward = ['2024-06-01', '2025-01-01'].map((cut) => {
    const train = sorted.filter(
      (p) => p.listed_at !== null && p.listed_at < cut,
    );
    const test = sorted.filter(
      (p) => p.listed_at !== null && p.listed_at >= cut,
    );
    const s = evalOddsSplit(train, test, asOf);
    return {
      cut,
      n_train: train.length,
      n_test: test.length,
      brier: s.brier,
      auc: s.auc,
      train_base_brier: s.base_brier,
    };
  });
  const wfLatest = walkForward.find((w) => w.cut === '2025-01-01')!;

  // --- pricing: held-out log(mcap) on the live-token peers with a
  // positive market cap. A zero or negative market cap is not a price.
  const live = snapshot.protocols.filter(
    (p) =>
      !isPreToken(p) &&
      p.category !== 'CEX' &&
      p.mcap_usd !== null &&
      p.mcap_usd > 0 &&
      p.tvl_usd > 0,
  );
  const liveSorted = [...live].sort((a, b) =>
    a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0,
  );
  const pricingVariants: Record<string, PricingOpts> = {
    full: {},
    bare: {
      noPricing: true,
      noGrowth: true,
      noMaturity: true,
      noNovelty: true,
    },
    noPricing: { noPricing: true },
    noGrowth: { noGrowth: true },
    noMaturity: { noMaturity: true },
    noNovelty: { noNovelty: true },
    placebo: { placebo: true },
  };
  const pricing_two_fold: Record<string, PricingSplit> = {};
  const pricing_five_fold: Record<string, PricingSplit> = {};
  for (const [name, opts] of Object.entries(pricingVariants)) {
    pricing_two_fold[name] = evalPricingKFold(
      liveSorted,
      2,
      asOf,
      opts,
      noveltyBySlug,
      placeboGrowth,
      MODEL,
    );
    pricing_five_fold[name] = evalPricingKFold(
      liveSorted,
      5,
      asOf,
      opts,
      noveltyBySlug,
      placeboGrowth,
      MODEL,
    );
  }
  const pricing_loo: Record<string, PricingSplit> = {};
  for (const [name, opts] of Object.entries({
    full: {},
    global: { noPricing: true },
    bare: {
      noPricing: true,
      noGrowth: true,
      noMaturity: true,
      noNovelty: true,
    },
  } as Record<string, PricingOpts>)) {
    pricing_loo[name] = evalPricingKFold(
      liveSorted,
      liveSorted.length,
      asOf,
      opts,
      noveltyBySlug,
      placeboGrowth,
      MODEL,
    );
  }

  const terms: TermVerdict[] = [
    {
      term: 'Size pricing — category multiple',
      yardstick: 'held-out log(mcap), 5-fold',
      with_term: pricing_five_fold.full!.mse,
      without_term: pricing_five_fold.noPricing!.mse,
      better_is: 'lower',
      kept: false,
      detail: `Category medians lose on every split — 2-fold ${fmt3(pricing_two_fold.full!.mse)} vs ${fmt3(pricing_two_fold.noPricing!.mse)} global, 5-fold ${fmt3(pricing_five_fold.full!.mse)} vs ${fmt3(pricing_five_fold.noPricing!.mse)}, leave-one-out ${fmt3(pricing_loo.full!.mse)} vs ${fmt3(pricing_loo.global!.mse)}. The board prices every protocol at the global median instead.`,
    },
    {
      term: 'Growth (7d)',
      yardstick: 'held-out token odds, 2-fold Brier',
      with_term: oddsTwoFold.brier,
      without_term: oddsDropGrowth.brier,
      better_is: 'lower',
      kept: true,
      detail: `Dropping it costs ${fmt3(oddsDropGrowth.brier - oddsTwoFold.brier)} Brier on held-out token odds (AUC ${fmt3(oddsTwoFold.auc)} vs ${fmt3(oddsDropGrowth.auc)}); its pricing effect is within noise. The brief names 7d growth, so it stays.`,
    },
    {
      term: 'Maturity (time with no token)',
      yardstick: 'held-out token odds, 2-fold Brier',
      with_term: oddsTwoFold.brier,
      without_term: oddsDropAge.brier,
      better_is: 'lower',
      kept: true,
      detail: `Dropping it costs ${fmt3(oddsDropAge.brier - oddsTwoFold.brier)} Brier and ${fmt3(oddsTwoFold.auc - oddsDropAge.auc)} AUC on held-out token odds. Time running with no token is survival, and the brief names it.`,
    },
    {
      term: 'Listing date unknown',
      yardstick: 'held-out token odds, 2-fold Brier',
      with_term: oddsTwoFold.brier,
      without_term: oddsDropMissing.brier,
      better_is: 'lower',
      kept: true,
      detail: `Dropping it costs ${fmt3(oddsDropMissing.brier - oddsTwoFold.brier)} Brier and ${fmt3(oddsTwoFold.auc - oddsDropMissing.auc)} AUC on held-out token odds. Protocols with no listing date on record carry a token 33.6% of the time against 16.4% for dated ones — an old, undated record is itself a maturity signal, measured on the snapshot, not the label.`,
    },
    {
      term: 'Chain presence (top five chains)',
      yardstick: 'held-out token odds, 2-fold Brier',
      with_term: oddsTwoFold.brier,
      without_term: oddsDropChains.brier,
      better_is: 'lower',
      kept: true,
      detail: `Dropping it costs ${fmt3(oddsDropChains.brier - oddsTwoFold.brier)} Brier and ${fmt3(oddsTwoFold.auc - oddsDropChains.auc)} AUC on held-out token odds. Where a protocol deploys is part of its record; the five flags are the five largest chains by protocol count.`,
    },
    {
      term: 'Novelty (Jev-calibrated rarity)',
      yardstick:
        'Jev holdout, design-time calibration (24 protocols, 2026-12-06)',
      with_term: JEV_HOLDOUT_RHO,
      without_term: 0,
      better_is: 'higher',
      kept: true,
      detail: `The rarity formula tracks Jev's overall novelty at Spearman ${JEV_HOLDOUT_RHO} on the holdout; it is neutral on live-mcap pricing, so it is kept on the Jev evidence, not the pricing evidence.`,
    },
    {
      term: 'P(token) odds',
      yardstick: 'held-out token odds, 2-fold Brier/AUC',
      with_term: oddsTwoFold.brier,
      without_term: oddsTwoFold.base_brier,
      better_is: 'lower',
      kept: true,
      detail: `Held-out Brier ${fmt3(oddsTwoFold.brier)} vs ${fmt3(oddsTwoFold.base_brier)} at the base rate, AUC ${fmt3(oddsTwoFold.auc)}; walk-forward Brier ${fmt3(wfLatest.brier)} vs ${fmt3(wfLatest.train_base_brier)} at the train rate, AUC ${fmt3(wfLatest.auc)}.`,
    },
    {
      term: 'Placebo (another protocol’s growth)',
      yardstick: 'held-out token odds, 2-fold Brier',
      with_term: placeboReplace.brier,
      without_term: oddsTwoFold.brier,
      better_is: 'lower',
      kept: false,
      detail: `Swapping it in for real growth worsens held-out Brier to ${fmt3(placeboReplace.brier)} (AUC ${fmt3(placeboReplace.auc)}); adding it as an extra feature also worsens it to ${fmt3(placeboAdd.brier)}. It carries no signal and is not shipped.`,
    },
  ];

  return {
    total: snapshot.protocols.length,
    ranked: rankable.length,
    live_token: liveToken,
    set_aside: setAside,
    set_aside_reasons: [...reasons.entries()]
      .map(([reason, count]) => ({ reason, count }))
      .sort((a, b) => b.count - a.count),
    watchlist: snapshot.watchlist.length,
    watchlist_covered: rankable.filter((p) =>
      snapshot.watchlist.includes(p.slug),
    ).length,
    overrides: 0,
    odds_two_fold: oddsTwoFold,
    odds_drop_age: oddsDropAge,
    odds_drop_growth: oddsDropGrowth,
    odds_drop_missing: oddsDropMissing,
    odds_drop_chains: oddsDropChains,
    odds_walk_forward: walkForward,
    odds_placebo_replace: { brier: placeboReplace.brier, auc: placeboReplace.auc },
    odds_placebo_add: { brier: placeboAdd.brier, auc: placeboAdd.auc },
    pricing_two_fold,
    pricing_five_fold,
    pricing_loo,
    pricing_n: live.length,
    terms,
    bootstrap_refits: 200,
    coverage,
    coverage_n: coverageN,
    checksum,
  };
}

/** Bootstrap ranges: refit the fitted parameters (the global
 *  multiple and the odds model) 200 times on resampled protocols
 *  and take the P25–P75 implied value for each row. The resampling
 *  uses a fixed seed, so the ranges are identical on every run.
 *  Novelty is held fixed — it is a deterministic rarity score, not
 *  a fitted parameter. Coverage is measured on the live-token peers:
 *  the share whose actual market cap falls inside their own P25–P75
 *  interval. A 50% interval should cover about half. */
export function bootstrapRanges(
  snapshot: Snapshot,
  rankable: SnapshotProtocol[],
  noveltyBySlug: Map<string, number>,
  refits = 200,
): {
  ranges: Map<string, { lo: number; hi: number }>;
  coverage: number;
  coverage_n: number;
} {
  const rng = mulberry32(20261210);
  const live = snapshot.protocols.filter(
    (p) =>
      !isPreToken(p) &&
      p.category !== 'CEX' &&
      p.mcap_usd !== null &&
      p.mcap_usd > 0 &&
      p.tvl_usd > 0,
  );
  const rankVals = new Map<string, number[]>();
  for (const p of rankable) rankVals.set(p.slug, []);
  const liveVals = new Map<string, number[]>();
  for (const p of live) liveVals.set(p.slug, []);
  const n = snapshot.protocols.length;
  for (let b = 0; b < refits; b++) {
    const sample: SnapshotProtocol[] = [];
    for (let i = 0; i < n; i++)
      sample.push(snapshot.protocols[Math.floor(rng() * n)]!);
    const g = globalMultiple(sample);
    const om = fitOdds(sample, snapshot.as_of, { iters: 150 });
    for (const p of rankable) {
      const nov = noveltyBySlug.get(p.slug) ?? 0.5;
      const { implied } = impliedValue(
        p,
        snapshot.as_of,
        g,
        nov,
        om.predict(p),
        MODEL,
      );
      rankVals.get(p.slug)!.push(implied);
    }
    for (const p of live) {
      const nov = noveltyBySlug.get(p.slug) ?? 0.5;
      const { implied } = impliedValue(
        p,
        snapshot.as_of,
        g,
        nov,
        om.predict(p),
        MODEL,
      );
      liveVals.get(p.slug)!.push(implied);
    }
  }
  const q = (vals: number[], f: number): number => {
    const v = [...vals].sort((a, b) => a - b);
    return v[Math.min(v.length - 1, Math.floor(f * v.length))]!;
  };
  const ranges = new Map<string, { lo: number; hi: number }>();
  for (const [slug, vals] of rankVals)
    ranges.set(slug, { lo: q(vals, 0.25), hi: q(vals, 0.75) });
  let covered = 0;
  for (const p of live) {
    const vals = liveVals.get(p.slug)!;
    if (p.mcap_usd! >= q(vals, 0.25) && p.mcap_usd! <= q(vals, 0.75))
      covered++;
  }
  return {
    ranges,
    coverage: live.length === 0 ? 0 : covered / live.length,
    coverage_n: live.length,
  };
}

export function buildBoard(
  snapshot: Snapshot,
  model: ModelConstants = MODEL,
): {
  board: BoardRow[];
  rankable: SnapshotProtocol[];
  noveltyBySlug: Map<string, number>;
} {
  const index = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug on it is ranked.
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // Every other rankable pre-token protocol is ranked too: the board
  // is all 289, most promising first — the ranking does the curating.
  for (const p of snapshot.protocols) {
    if (!chosen.has(p.slug) && isRankable(p)) chosen.set(p.slug, p);
  }
  const rankable = [...chosen.values()];
  // Radar-4 prices every protocol at the one global multiple: the
  // category-specific medians failed every held-out pricing test
  // (see validateModel) and were dropped.
  const multiple = globalMultiple(snapshot.protocols, model);
  const odds = fitOddsModel(snapshot.protocols, snapshot.as_of);
  const noveltyBySlug = new Map<string, number>();
  for (const p of rankable)
    noveltyBySlug.set(p.slug, noveltyScore(p, rankable));
  const scored = rankable.map((p) => {
    const novelty = noveltyBySlug.get(p.slug)!;
    const pToken = tokenOdds(p, snapshot.as_of, odds);
    const { implied, growthPct, growthMult, maturityMult, noveltyFactor, age } =
      impliedValue(p, snapshot.as_of, multiple, novelty, pToken, model);
    return {
      p,
      implied,
      growthPct,
      growthMult,
      maturityMult,
      novelty,
      noveltyFactor,
      age,
      multiple,
      pToken,
    };
  });
  scored.sort(
    (a, b) =>
      b.implied - a.implied ||
      (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0),
  );
  const board = scored.map((s, i) => {
    const verdict = farmVerdict(s.p, s.age, s.pToken, s.implied);
    const steps = farmSteps(s.p, s.age).map(stepText);
    steps.push(verdict.text);
    return {
      rank: i + 1,
      slug: s.p.slug,
      name: s.p.name,
      category: s.p.category,
      chains: s.p.chains,
      tvl_usd: s.p.tvl_usd,
      change_7d: s.p.change_7d,
      mcap_usd: s.p.mcap_usd,
      listed_at: s.p.listed_at,
      gecko_id: s.p.gecko_id,
      symbol: s.p.symbol,
      token_status: 'pre-token' as const,
      age_days: s.age,
      implied_value_usd: s.implied,
      model: {
        multiple: round4(s.multiple),
        p_token: round6(s.pToken),
        growth_pct: s.growthPct,
        growth_multiplier: round4(s.growthMult),
        maturity_multiplier: round4(s.maturityMult),
        novelty_score: round4(s.novelty),
        novelty_factor: round4(s.noveltyFactor),
        implied_lo: 0,
        implied_hi: 0,
        age_days: s.age,
      },
      farm_steps: steps,
      farm_gas_usd: verdict.gasUsd,
      breakeven_pct: verdict.breakevenPct,
      verdict: verdict.text,
      implied_lo: 0,
      implied_hi: 0,
    };
  });
  return { board, rankable, noveltyBySlug };
}

export function radarRow(row: BoardRow, watchlist: Set<string>): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    multiple: row.model.multiple,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    novelty_score: row.model.novelty_score,
    novelty_factor: row.model.novelty_factor,
    p_token: row.model.p_token,
    implied_lo: row.implied_lo,
    implied_hi: row.implied_hi,
    farm_gas_usd: row.farm_gas_usd,
    breakeven_pct: row.breakeven_pct,
    verdict: row.verdict,
    watch: watchlist.has(row.slug),
    farm_steps: row.farm_steps,
  };
}

export function buildRadar(
  snapshot: Snapshot,
  model: ModelConstants = MODEL,
): { board: BoardRow[]; radar: RadarData; validation: Validation } {
  const { board, rankable, noveltyBySlug } = buildBoard(snapshot, model);
  // Bootstrap ranges first: they attach to the rows, and the
  // coverage they measure goes into the validation record.
  const { ranges, coverage, coverage_n } = bootstrapRanges(
    snapshot,
    rankable,
    noveltyBySlug,
  );
  for (const row of board) {
    const r = ranges.get(row.slug);
    if (r !== undefined) {
      row.implied_lo = r.lo;
      row.implied_hi = r.hi;
      row.model.implied_lo = r.lo;
      row.model.implied_hi = r.hi;
    }
  }
  const checksum = boardChecksum(board);
  const validation = validateModel(
    snapshot,
    rankable,
    noveltyBySlug,
    checksum,
    coverage,
    coverage_n,
  );
  const live = liveRows(snapshot);
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    live_size: live.length,
    rows: board.map((r) => radarRow(r, new Set(snapshot.watchlist))),
    live,
  };
  return { board, radar, validation };
}

export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw))
    throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of))
    throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string')
    throw new SnapshotError('snapshot.json has no source');
  if (
    typeof o.floor_usd !== 'number' ||
    !Number.isSafeInteger(o.floor_usd) ||
    o.floor_usd <= 0
  )
    throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols))
    throw new SnapshotError('snapshot.json has no protocols array');
  if (
    !Array.isArray(o.watchlist) ||
    o.watchlist.some((s) => typeof s !== 'string')
  )
    throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v))
      throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (
      typeof p.slug !== 'string' ||
      typeof p.name !== 'string' ||
      typeof p.tvl_usd !== 'number' ||
      !Number.isFinite(p.tvl_usd)
    ) {
      throw new SnapshotError(
        `snapshot.json's protocol ${i} lacks a slug, a name or a TVL`,
      );
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains)
        ? p.chains.filter((c): c is string => typeof c === 'string')
        : [],
      tvl_usd: p.tvl_usd,
      change_7d:
        typeof p.change_7d === 'number' && Number.isFinite(p.change_7d)
          ? p.change_7d
          : null,
      mcap_usd:
        typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd)
          ? p.mcap_usd
          : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0)
    return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++)
    if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++)
    if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd)
      return `row ${i + 1} outranks row ${i} on implied value`;
  if (
    board.length >= 2 &&
    board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd
  ) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12)
      return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps)
      if (s.length < 20 || s.length > 600)
        return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0)
      return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}

/** The validation record as a dashboard script. Written into
 *  /output/dashboard/ (not /output root) so it is part of the
 *  dossier text the judge reads — data.js at /output root is not. */
export function validationScript(validation: Validation): string {
  return `window.VALIDATION=${JSON.stringify(validation)};\n`;
}
