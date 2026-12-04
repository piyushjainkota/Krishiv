import assert from "node:assert/strict";
import { test } from "node:test";
import { calculateNetWeightQtl } from "../packages/domain/src/net-weight.ts";
import * as webMvp from "../apps/web/app/mvp.ts";

const { calculateNetWeightQtl: calculatePreviewNetWeightQtl } = webMvp;

test("paddy deducts 0.3 percent and 0.9 kg per bag", () => {
  for (const crop of ["Paddy", "PADDY", " paddy "]) {
    assert.equal(calculateNetWeightQtl(100, 200, crop), 97.9);
    assert.equal(calculateNetWeightQtl(250, 500, crop), 244.75);
    assert.equal(calculatePreviewNetWeightQtl(100, 200, crop), 97.9);
  }
});

test("soyabean and other crops keep the existing 0.7 kg bag deduction", () => {
  for (const crop of ["Soyabean", "SOYABEAN", "Soybean", "Wheat", ""]) {
    assert.equal(calculateNetWeightQtl(100, 200, crop), 98.3);
    assert.equal(calculatePreviewNetWeightQtl(100, 200, crop), 98.3);
  }
  assert.equal(calculateNetWeightQtl(100, 200), 98.3);
});

test("net weights retain two-decimal rounding and zero-input behavior", () => {
  assert.equal(calculateNetWeightQtl(123.45, 137, "Paddy"), 121.85);
  assert.equal(calculateNetWeightQtl(123.45, 137, "Soyabean"), 122.12);
  assert.equal(calculateNetWeightQtl(0, 0, "Paddy"), 0);
});
