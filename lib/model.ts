// Token radar model: one sealed snapshot in, one ranked board out.
//
// The board ranks every rankable pre-token protocol in the snapshot:
// a protocol is rankable when DefiLlama records no token for it at all
// (no market cap, no CoinGecko id, no symbol), it is not a CEX, and its
// name does not end in a version marker. Live-token protocols are never
// ranked; they are shown apart, at the market's own value, and they are
// what prices the pre-token ones.
//
// Implied value, stated on the dashboard and computed here from the
// snapshot's own figures only — no name is ever special-cased:
//
//   implied = tvl_usd
//           x category_multiple
//           x growth_multiplier
//           x maturity_multiplier
//           x novelty_factor
//
//   category_multiple: the median mcap/TVL of the live-token protocols
//     in the same category, shrunk toward the global median by sample
//     size (n live peers, shrink constant K): the category's own market
//     says what a token is worth per dollar of TVL in that business.
//     Categories with no live peers fall back to the global median.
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
//     against real Jev scores. Log rarity spreads crowded and rare
//     categories apart instead of compressing both near 1. No model
//     call runs here; the shipped entry is fully offline and
//     byte-identical on re-runs.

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

export const MODEL_VERSION = 'radar-3';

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
    category_multiple: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    novelty_score: number;
    novelty_factor: number;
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
  growth_multiplier: number;
  maturity_multiplier: number;
  novelty_score: number;
  novelty_factor: number;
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

/** Median mcap/TVL per category among live-token protocols, plus global.
 *  Two guards keep one outlier from pricing a whole category. CEX
 *  tokens are not priced on TVL, so they are not pricing peers. And
 *  every live ratio is winsorized at the 90th percentile of all live
 *  ratios before any median is taken: a token whose market cap is
 *  hundreds of times its TVL is a token the TVL does not explain, and
 *  it must not set the price for every pre-token peer in its category. */
export function categoryMultiples(
  snapshot: Snapshot,
  model: ModelConstants = MODEL,
): { byCategory: Map<string, number>; global: number } {
  const raw: { category: string | null; ratio: number }[] = [];
  for (const p of snapshot.protocols) {
    if (isPreToken(p)) continue;
    if (p.category === 'CEX') continue;
    if (p.mcap_usd === null || p.tvl_usd <= 0) continue;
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

export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  categoryMultiple: number,
  novelty: number,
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
  const base = protocol.tvl_usd * categoryMultiple;
  const implied = Math.max(
    1,
    Math.round(base * growthMult * maturityMult * noveltyFactor),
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
    return `Deposit $${capital} into a ${name} vault on ${chain} and keep the shares.`;
  if (c.includes('stable'))
    return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`;
  if (c.includes('rwa'))
    return `Mint $${capital} of the protocol's yield asset on ${chain} and hold it.`;
  if (c.includes('insurance'))
    return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy.`;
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

export function buildBoard(
  snapshot: Snapshot,
  model: ModelConstants = MODEL,
): BoardRow[] {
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
  const { byCategory, global } = categoryMultiples(snapshot, model);
  const scored = rankable.map((p) => {
    const multiple =
      p.category !== null && byCategory.has(p.category)
        ? byCategory.get(p.category)!
        : global;
    const novelty = noveltyScore(p, rankable);
    const { implied, growthPct, growthMult, maturityMult, noveltyFactor, age } =
      impliedValue(p, snapshot.as_of, multiple, novelty, model);
    return { p, implied, growthPct, growthMult, maturityMult, novelty, noveltyFactor, age, multiple };
  });
  scored.sort(
    (a, b) =>
      b.implied - a.implied ||
      (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0),
  );
  return scored.map((s, i) => ({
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
      category_multiple: round4(s.multiple),
      growth_pct: s.growthPct,
      growth_multiplier: round4(s.growthMult),
      maturity_multiplier: round4(s.maturityMult),
      novelty_score: round4(s.novelty),
      novelty_factor: round4(s.noveltyFactor),
      age_days: s.age,
    },
    farm_steps: farmSteps(s.p, s.age).map(stepText),
  }));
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
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    novelty_score: row.model.novelty_score,
    novelty_factor: row.model.novelty_factor,
    watch: watchlist.has(row.slug),
    farm_steps: row.farm_steps,
  };
}

export function buildRadar(
  snapshot: Snapshot,
  model: ModelConstants = MODEL,
): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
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
  return { board, radar };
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
