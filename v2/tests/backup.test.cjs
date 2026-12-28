const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const load = (file) => import(pathToFileURL(path.join(__dirname, "../src/domain", file)).href);

const item = (id, savedAt, more = {}) => ({ id, address: id + " St, Miami, FL 33133", savedAt, flood: { zone: "AE", high: true, partOfParcel: false, moderate: false },
  stormLossPer100k: 78, elevationFt: 6.5, seaLevel: { result: "water", feet: 3 }, price: 400000, monthlyRent: 2000, tax: 7000, noiYieldPct: 3.4, cashFlow: -100, stressCashFlow: -900,
  missing: [], sources: { usable: 4, total: 4 }, inputs: { price: "400000", tax: "7000" }, examples: [], estimated: ["tax"], facts: { type: "Condo", beds: "1" }, ...more });
const memory = (items = []) => { let value = JSON.stringify(items); return { getItem: () => value, setItem: (key, next) => { value = next; } }; };

test("a backup comes back unchanged on an empty browser", async () => {
  const { buildBackup, readBackup, mergeBackup } = await load("backup.js");
  const items = [item("1", "2026-12-01T00:00:00.000Z"), item("2", "2026-12-02T00:00:00.000Z")];
  const storage = memory();
  assert.deepEqual(mergeBackup(storage, readBackup(buildBackup(items))), { added: 2, updated: 0, kept: 0 });
  assert.deepEqual(JSON.parse(storage.getItem()), items);
});

test("the most recent record of a property wins and others stay", async () => {
  const { mergeBackup } = await load("backup.js");
  const storage = memory([item("1", "2026-12-05T00:00:00.000Z"), item("2", "2026-12-01T00:00:00.000Z"), item("9", "2026-12-01T00:00:00.000Z")]);
  const result = mergeBackup(storage, [item("1", "2026-12-01T00:00:00.000Z", { price: 1 }), item("2", "2026-12-08T00:00:00.000Z", { price: 2 }), item("3", "2026-12-01T00:00:00.000Z")]);
  assert.deepEqual(result, { added: 1, updated: 1, kept: 1 });
  assert.deepEqual(JSON.parse(storage.getItem()).map(({ id, price }) => [id, price]), [["1", 400000], ["2", 2], ["9", 400000], ["3", 400000]]);
});

test("other files are refused", async () => {
  const { readBackup } = await load("backup.js");
  for (const content of ["", "hello", "null", "[]", "{}", '{"format":"coastalscore-properties","version":2,"items":[]}', '{"format":"coastalscore-properties","version":1,"items":[{"id":1}]}'])
    assert.throws(() => readBackup(content));
});

test("damaged fields cannot break the pages or invent a result", async () => {
  const { readBackup } = await load("backup.js");
  const { comparisonContent } = await load("client-page.js");
  const damaged = item("1", "2026-12-01T00:00:00Z", { noiYieldPct: "9", missing: "none", sources: null, flood: "X", seaLevel: { result: "water" }, elevationFt: "6", facts: [1], examples: 4, extra: { a: 1 } });
  const [clean] = readBackup(JSON.stringify({ format: "coastalscore-properties", version: 1, items: [damaged, null, { id: "x" }] }));
  assert.deepEqual([clean.noiYieldPct, clean.cashFlow, clean.missing, clean.flood, clean.seaLevel, clean.elevationFt, clean.extra], [null, null, ["inputs"], null, null, null, undefined]);
  assert.doesNotThrow(() => comparisonContent([clean, clean], "fr", { costs: true, rental: true }));
});

const remark = (note, updatedAt, status = "visited") => ({ followUp: { status, note, updatedAt } });

test("remarks survive a new save and never reach the client page", async () => {
  const { saveAnalysis, saveFollowUp, readSavedAnalyses } = await load("saved-property.js");
  const { comparisonContent } = await load("client-page.js");
  const storage = memory([item("1", "2026-12-01T00:00:00.000Z")]);
  saveFollowUp(storage, "1", { note: "Vendeur pressé" }, new Date("2026-12-02T00:00:00Z"));
  saveFollowUp(storage, "1", { status: "visited" }, new Date("2026-12-03T00:00:00Z"));
  saveFollowUp(storage, "gone", { note: "x" });
  saveAnalysis(storage, item("1", "2026-12-04T00:00:00.000Z", { price: 5 }));
  const [saved] = readSavedAnalyses(storage);
  assert.equal(saved.price, 5);
  assert.deepEqual(saved.followUp, { status: "visited", note: "Vendeur pressé", updatedAt: "2026-12-03T00:00:00.000Z" });
  assert.doesNotMatch(JSON.stringify(comparisonContent([saved], "fr", { costs: true, rental: true })), /pressé|visited|Visité/);
});

test("a backup keeps the latest figures and the latest remarks separately", async () => {
  const { buildBackup, readBackup, mergeBackup } = await load("backup.js");
  const storage = memory([item("1", "2026-12-05T00:00:00.000Z", { price: 5, ...remark("ancienne", "2026-12-01T00:00:00.000Z") }), item("2", "2026-12-01T00:00:00.000Z", remark("à garder", "2026-12-09T00:00:00.000Z"))]);
  const file = buildBackup([item("1", "2026-12-01T00:00:00.000Z", remark("nouvelle", "2026-12-06T00:00:00.000Z", "piraté")), item("2", "2026-12-08T00:00:00.000Z", { price: 2 })]);
  assert.deepEqual(mergeBackup(storage, readBackup(file)), { added: 0, updated: 2, kept: 0 });
  assert.deepEqual(JSON.parse(storage.getItem()).map((saved) => [saved.price, saved.followUp.note, saved.followUp.status]), [[5, "nouvelle", ""], [2, "à garder", "visited"]]);
  assert.deepEqual(mergeBackup(storage, readBackup(file)), { added: 0, updated: 0, kept: 2 });
});

test("a property saved too early is marked, also after a backup", async () => {
  const { buildSavedAnalysis } = await load("saved-property.js");
  const { buildBackup, readBackup } = await load("backup.js");
  const save = (pending) => buildSavedAnalysis({ address: "1 A St", record: null, evidence: [], scenario: { ok: false }, inputs: {}, pending });
  assert.equal(save(1).incomplete, true);
  assert.equal("incomplete" in save(0), false);
  assert.deepEqual(readBackup(buildBackup([save(1), save(0)])).map((saved) => saved.incomplete), [true, undefined]);
});
