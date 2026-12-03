/** Logistic regression written from scratch (no library): standardised inputs, an L2 penalty, Newton's method (IRLS), and the
 *  tools to judge a model honestly -- AUC, Brier score, repeated stratified cross-validation and a permutation test. Pure and
 *  dependency-free, so it runs in the app and in the training scripts alike. */

export interface LogisticModel {
  features: string[];
  mean: number[];
  std: number[];
  weights: number[];
  bias: number;
}

export interface FitOptions {
  /** Strength of the L2 penalty on the standardised weights (not on the bias). Default 1. */
  l2?: number;
  maxIterations?: number;
}

const sigmoid = (z: number) => (z >= 0 ? 1 / (1 + Math.exp(-z)) : Math.exp(z) / (1 + Math.exp(z)));

/** Solves A x = b (A square, symmetric positive definite after the penalty) by Gaussian elimination with pivoting. */
function solve(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    const d = M[c][c] || 1e-12;
    for (let r = c + 1; r < n; r++) {
      const f = M[r][c] / d;
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r][n];
    for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k];
    x[r] = s / (M[r][r] || 1e-12);
  }
  return x;
}

export function fitLogistic(X: number[][], y: number[], features: string[], options: FitOptions = {}): LogisticModel {
  const n = X.length;
  const d = features.length;
  if (n === 0 || y.length !== n) throw new Error("empty or mismatched training data");
  const l2 = options.l2 ?? 1;

  const mean = features.map((_, j) => X.reduce((s, r) => s + r[j], 0) / n);
  const std = features.map((_, j) => {
    const v = X.reduce((s, r) => s + (r[j] - mean[j]) ** 2, 0) / n;
    return Math.sqrt(v) || 1; // a constant column stays as it is
  });
  const Z = X.map((r) => r.map((v, j) => (v - mean[j]) / std[j]));

  // parameters: [bias, w1..wd]
  let theta = new Array(d + 1).fill(0);
  for (let iter = 0; iter < (options.maxIterations ?? 60); iter++) {
    const grad = new Array(d + 1).fill(0);
    const H = Array.from({ length: d + 1 }, () => new Array(d + 1).fill(0));
    for (let i = 0; i < n; i++) {
      const z = theta[0] + Z[i].reduce((s, v, j) => s + v * theta[j + 1], 0);
      const p = sigmoid(z);
      const w = Math.max(p * (1 - p), 1e-6);
      const e = p - y[i];
      grad[0] += e;
      for (let j = 0; j < d; j++) grad[j + 1] += e * Z[i][j];
      H[0][0] += w;
      for (let j = 0; j < d; j++) {
        H[0][j + 1] += w * Z[i][j];
        H[j + 1][0] += w * Z[i][j];
        for (let k = 0; k < d; k++) H[j + 1][k + 1] += w * Z[i][j] * Z[i][k];
      }
    }
    for (let j = 0; j < d; j++) {
      grad[j + 1] += l2 * theta[j + 1];
      H[j + 1][j + 1] += l2;
    }
    const step = solve(H, grad);
    theta = theta.map((t, k) => t - step[k]);
    if (Math.max(...step.map(Math.abs)) < 1e-7) break;
  }
  return { features, mean, std, weights: theta.slice(1), bias: theta[0] };
}

export function predictProba(model: LogisticModel, x: number[]): number {
  let z = model.bias;
  for (let j = 0; j < model.weights.length; j++) z += ((x[j] - model.mean[j]) / model.std[j]) * model.weights[j];
  return sigmoid(z);
}

/** Area under the ROC curve (ties count half): the chance that a random positive scores above a random negative. */
export function auc(y: number[], scores: number[]): number {
  const pos: number[] = [];
  const neg: number[] = [];
  y.forEach((label, i) => (label === 1 ? pos : neg).push(scores[i]));
  if (pos.length === 0 || neg.length === 0) return NaN;
  let wins = 0;
  for (const p of pos) for (const q of neg) wins += p > q ? 1 : p === q ? 0.5 : 0;
  return wins / (pos.length * neg.length);
}

export const brier = (y: number[], p: number[]) => y.reduce((s, v, i) => s + (p[i] - v) ** 2, 0) / y.length;
export const accuracy = (y: number[], p: number[], threshold = 0.5) => y.reduce((s, v, i) => s + ((p[i] >= threshold ? 1 : 0) === v ? 1 : 0), 0) / y.length;

/** A small seeded random generator, so every experiment can be repeated exactly. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle<T>(items: T[], rand: () => number): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Folds that keep the share of positives in each. */
export function stratifiedFolds(y: number[], k: number, rand: () => number): number[][] {
  const folds: number[][] = Array.from({ length: k }, () => []);
  for (const label of [0, 1]) {
    const idx = shuffle(
      y.map((v, i) => (v === label ? i : -1)).filter((i) => i >= 0),
      rand,
    );
    idx.forEach((i, n) => folds[n % k].push(i));
  }
  return folds;
}

export interface CvResult {
  aucs: number[];
  briers: number[];
  meanAuc: number;
  sdAuc: number;
  meanBrier: number;
  /** The same score a model that always says the base rate would get. */
  baselineBrier: number;
}

/** Repeated stratified k-fold cross-validation: every score is on rows the model did not see. */
export function crossValidate(X: number[][], y: number[], features: string[], opts: { k?: number; repeats?: number; seed?: number; fit?: FitOptions } = {}): CvResult {
  const k = opts.k ?? 5;
  const repeats = opts.repeats ?? 20;
  const rand = mulberry32(opts.seed ?? 1);
  const aucs: number[] = [];
  const briers: number[] = [];
  for (let r = 0; r < repeats; r++) {
    const folds = stratifiedFolds(y, k, rand);
    const pred = new Array(y.length).fill(0.5);
    for (let f = 0; f < k; f++) {
      const test = new Set(folds[f]);
      const trainIdx = y.map((_, i) => i).filter((i) => !test.has(i));
      const model = fitLogistic(
        trainIdx.map((i) => X[i]),
        trainIdx.map((i) => y[i]),
        features,
        opts.fit,
      );
      for (const i of folds[f]) pred[i] = predictProba(model, X[i]);
    }
    aucs.push(auc(y, pred));
    briers.push(brier(y, pred));
  }
  const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
  const m = mean(aucs);
  const base = y.reduce((s, v) => s + v, 0) / y.length;
  return {
    aucs,
    briers,
    meanAuc: m,
    sdAuc: Math.sqrt(aucs.reduce((s, v) => s + (v - m) ** 2, 0) / aucs.length),
    meanBrier: mean(briers),
    baselineBrier: brier(y, new Array(y.length).fill(base)),
  };
}

/** How often shuffled labels score as well as the real ones in cross-validation (a small share means the signal is real). */
export function permutationPValue(X: number[][], y: number[], features: string[], observedAuc: number, opts: { permutations?: number; seed?: number; fit?: FitOptions } = {}): number {
  const rand = mulberry32((opts.seed ?? 7) + 1000);
  const n = opts.permutations ?? 200;
  let atLeast = 0;
  for (let i = 0; i < n; i++) {
    const shuffled = shuffle(y, rand);
    const cv = crossValidate(X, shuffled, features, { k: 5, repeats: 1, seed: Math.floor(rand() * 1e9), fit: opts.fit });
    if (cv.meanAuc >= observedAuc) atLeast++;
  }
  return (atLeast + 1) / (n + 1);
}

/** Cross-validation where all rows of one group (here: one teacher) fall in the same fold, so the model is always judged on
 *  teachers it has never seen. Rows of one person are alike, and ordinary folds would let the model recognise the person. */
export function groupedCrossValidate(X: number[][], y: number[], groups: string[], features: string[], opts: { k?: number; repeats?: number; seed?: number; fit?: FitOptions } = {}): CvResult {
  const k = opts.k ?? 5;
  const repeats = opts.repeats ?? 20;
  const rand = mulberry32(opts.seed ?? 1);
  const unique = [...new Set(groups)];
  const aucs: number[] = [];
  const briers: number[] = [];
  for (let r = 0; r < repeats; r++) {
    const order = shuffle(unique, rand);
    const foldOf = new Map<string, number>();
    order.forEach((g, i) => foldOf.set(g, i % k));
    const pred = new Array(y.length).fill(0.5);
    for (let f = 0; f < k; f++) {
      const trainIdx = y.map((_, i) => i).filter((i) => foldOf.get(groups[i]) !== f);
      const testIdx = y.map((_, i) => i).filter((i) => foldOf.get(groups[i]) === f);
      if (trainIdx.length === 0 || testIdx.length === 0) continue;
      const model = fitLogistic(
        trainIdx.map((i) => X[i]),
        trainIdx.map((i) => y[i]),
        features,
        opts.fit,
      );
      for (const i of testIdx) pred[i] = predictProba(model, X[i]);
    }
    aucs.push(auc(y, pred));
    briers.push(brier(y, pred));
  }
  const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
  const m = mean(aucs);
  const base = y.reduce((s, v) => s + v, 0) / y.length;
  return { aucs, briers, meanAuc: m, sdAuc: Math.sqrt(aucs.reduce((s, v) => s + (v - m) ** 2, 0) / aucs.length), meanBrier: mean(briers), baselineBrier: brier(y, new Array(y.length).fill(base)) };
}

/** The permutation test for grouped data: whole teachers' answer patterns are swapped between teachers who have the same
 *  number of rows, so each teacher keeps his own pattern of answers and only its link to his features is broken. */
export function groupedPermutationPValue(X: number[][], y: number[], groups: string[], features: string[], observedAuc: number, opts: { permutations?: number; seed?: number; fit?: FitOptions } = {}): number {
  const rand = mulberry32((opts.seed ?? 7) + 5000);
  const n = opts.permutations ?? 200;
  const members = new Map<string, number[]>();
  groups.forEach((g, i) => members.set(g, [...(members.get(g) ?? []), i]));
  const bySize = new Map<number, string[]>();
  for (const [g, idx] of members) bySize.set(idx.length, [...(bySize.get(idx.length) ?? []), g]);
  let atLeast = 0;
  for (let p = 0; p < n; p++) {
    const yPerm = [...y];
    for (const list of bySize.values()) {
      const shuffled = shuffle(list, rand);
      list.forEach((g, i) => {
        const from = members.get(shuffled[i])!;
        members.get(g)!.forEach((row, j) => (yPerm[row] = y[from[j]]));
      });
    }
    const cv = groupedCrossValidate(X, yPerm, groups, features, { k: 5, repeats: 1, seed: Math.floor(rand() * 1e9), fit: opts.fit });
    if (cv.meanAuc >= observedAuc) atLeast++;
  }
  return (atLeast + 1) / (n + 1);
}
