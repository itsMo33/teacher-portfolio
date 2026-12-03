import { describe, expect, it } from "vitest";
import { auc, crossValidate, fitLogistic, mulberry32, permutationPValue, predictProba, stratifiedFolds } from "./logistic";

function synthetic(n: number, signal: number, seed: number) {
  const rand = mulberry32(seed);
  const gauss = () => Math.sqrt(-2 * Math.log(rand() + 1e-12)) * Math.cos(2 * Math.PI * rand());
  const X: number[][] = [];
  const y: number[] = [];
  for (let i = 0; i < n; i++) {
    const label = rand() < 0.4 ? 1 : 0;
    X.push([gauss() + signal * label, gauss(), 5 + 0 * gauss()]); // informative, noise, constant
    y.push(label);
  }
  return { X, y };
}

describe("logistic regression", () => {
  it("learns a clear signal and ranks it well", () => {
    const { X, y } = synthetic(300, 3, 1);
    const model = fitLogistic(X, y, ["signal", "noise", "constant"]);
    const scores = X.map((r) => predictProba(model, r));
    expect(auc(y, scores)).toBeGreaterThan(0.95);
    expect(model.weights[0]).toBeGreaterThan(Math.abs(model.weights[1]) * 3);
    expect(Number.isFinite(model.weights[2])).toBe(true); // a constant column does not break the fit
  });

  it("probabilities are calibrated roughly: the mean prediction matches the base rate", () => {
    const { X, y } = synthetic(500, 1.5, 2);
    const model = fitLogistic(X, y, ["a", "b", "c"]);
    const mean = X.reduce((s, r) => s + predictProba(model, r), 0) / X.length;
    const base = y.reduce((s, v) => s + v, 0) / y.length;
    expect(Math.abs(mean - base)).toBeLessThan(0.02);
  });

  it("cross-validation sees no signal in noise, and a real one in data with signal", () => {
    const noise = synthetic(120, 0, 3);
    const cvNoise = crossValidate(noise.X, noise.y, ["a", "b", "c"], { repeats: 10 });
    expect(cvNoise.meanAuc).toBeLessThan(0.65);
    const real = synthetic(120, 2, 3);
    const cvReal = crossValidate(real.X, real.y, ["a", "b", "c"], { repeats: 10 });
    expect(cvReal.meanAuc).toBeGreaterThan(0.85);
    expect(cvReal.meanBrier).toBeLessThan(cvReal.baselineBrier);
  });

  it("the permutation test separates signal from noise", () => {
    const real = synthetic(100, 2, 4);
    const cv = crossValidate(real.X, real.y, ["a", "b", "c"], { repeats: 5 });
    expect(permutationPValue(real.X, real.y, ["a", "b", "c"], cv.meanAuc, { permutations: 30 })).toBeLessThan(0.1);
  });

  it("stratified folds keep the positives spread out and use every row once", () => {
    const y = [...new Array(30).fill(0), ...new Array(10).fill(1)];
    const folds = stratifiedFolds(y, 5, mulberry32(9));
    expect(folds.flat().sort((a, b) => a - b)).toEqual(y.map((_, i) => i));
    for (const f of folds) expect(f.filter((i) => y[i] === 1).length).toBe(2);
  });

  it("auc is 1 for a perfect order, 0.5 for ties", () => {
    expect(auc([0, 0, 1, 1], [0.1, 0.2, 0.8, 0.9])).toBe(1);
    expect(auc([0, 1], [0.5, 0.5])).toBe(0.5);
  });
});

import { groupedCrossValidate } from "./logistic";

describe("grouped cross-validation", () => {
  it("never puts one group on both sides, so a group-specific pattern cannot be memorised", () => {
    // 40 people, 5 rows each; the rows of a person share a random label and a feature that only identifies him
    const rand = mulberry32(21);
    const X: number[][] = [];
    const y: number[] = [];
    const g: string[] = [];
    for (let p = 0; p < 40; p++) {
      const label = rand() < 0.5 ? 1 : 0;
      const id = rand();
      for (let r = 0; r < 5; r++) {
        X.push([id + 0.001 * rand()]);
        y.push(label);
        g.push(`p${p}`);
      }
    }
    const plain = crossValidate(X, y, ["id"], { repeats: 5, k: 5, seed: 3 });
    const grouped = groupedCrossValidate(X, y, g, ["id"], { repeats: 5, k: 5, seed: 3 });
    expect(grouped.meanAuc).toBeLessThan(0.7); // honest: the feature says nothing about a new person
    expect(plain.meanAuc).toBeGreaterThanOrEqual(grouped.meanAuc - 0.05);
  });
});
