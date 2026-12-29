import assert from "node:assert/strict";
import test from "node:test";
import { ApiError, PlanSync, readBackup, serializeBackup, type View } from "../lib/client";
import { cutoff, type Plan, type Snapshot } from "../lib/contract";

const job = {
  company: "Example", role: "Engineer", stage: "Applied",
  applied: cutoff, next: "", note: "",
};

function plan(memo: string): Plan {
  return { jobs: [], days: { [cutoff]: { memo } } };
}

const initial = { revision: 1, data: plan("Initial") };

test("legacy backup keeps the cutoff day, drops older records and removes extra flags", () => {
  const result = readBackup(JSON.stringify({
    days: { "2026-11-20": { memo: "Earlier" }, [cutoff]: { pages: "", 1: true } },
    jobs: [{ ...job, applied: "2026-11-20" }, job],
    historyAdded: true,
  }));
  assert.deepEqual(result, {
    days: { [cutoff]: { pages: "", 1: true } },
    jobs: [{ ...job, channel: "Unknown" }],
  });
  assert.deepEqual(readBackup(JSON.stringify(result)), result);
});

test("reject malformed backups, bad dates and invalid tasks", () => {
  for (const value of [
    "broken", "{}", '{"jobs":[]}', '{"jobs":[],"days":[]}',
    JSON.stringify({ jobs: [{}], days: {} }),
    JSON.stringify({ jobs: [{ ...job, applied: "2026-02-30" }], days: {} }),
    JSON.stringify({ jobs: [], days: { [cutoff]: { 1: 1 } } }),
  ]) assert.throws(() => readBackup(value));
});

function fixture(request: ConstructorParameters<typeof PlanSync>[0]) {
  const history: View[] = [];
  const sync = new PlanSync(request, value => history.push(value), () => assert.fail());
  return { sync, latest: () => history.at(-1)! };
}

test("invalid import never replaces the current plan or issues a write", async t => {
  const calls: (Snapshot | undefined)[] = [];
  const { sync, latest } = fixture(async write => {
    calls.push(write);
    return initial;
  });
  t.after(() => sync.stop());
  await sync.sync();
  await sync.restore(new File(['{"jobs":[{}],"days":{}}'], "bad.json"));
  assert.deepEqual(calls, [undefined]);
  assert.deepEqual(latest().data, initial.data);
  assert.match(latest().status, /Invalid backup/);
});

test("edits during an in-flight save use the accepted revision on the next write", async t => {
  const writes: Snapshot[] = [];
  const { sync, latest } = fixture(async write => {
    if (!write) return initial;
    writes.push(write);
    return { revision: write.revision + 1, data: write.data };
  });
  t.after(() => sync.stop());
  await sync.sync();
  sync.change(plan("First"));
  const saving = sync.sync();
  sync.change(plan("Second"));
  await saving;
  assert.deepEqual(latest().data, plan("Second"));
  assert.equal(sync.unsaved, true);
  await sync.sync();
  assert.deepEqual(writes, [
    { revision: 1, data: plan("First") },
    { revision: 2, data: plan("Second") },
  ]);
  assert.equal(sync.unsaved, false);
});

for (const race of ["poll", "write"]) {
  test(`a stale ${race} preserves the draft until explicit reload`, async t => {
    let remote = initial;
    const { sync, latest } = fixture(async write => {
      if (write) throw new ApiError(409);
      return remote;
    });
    t.after(() => sync.stop());
    await sync.sync();
    remote = { revision: 2, data: plan("Remote") };
    if (race === "write") sync.change(plan("Local"));
    const updating = sync.sync();
    if (race === "poll") sync.change(plan("Local"));
    await updating;
    assert.equal(latest().conflict, true);
    assert.deepEqual(latest().data, plan("Local"));
    await sync.reload();
    assert.deepEqual(latest().data, remote.data);
    assert.equal(latest().conflict, false);
    assert.equal(sync.unsaved, false);
  });
}

test("failed conflict reload keeps the draft and allows another explicit reload", async t => {
  let available = true;
  const { sync, latest } = fixture(async write => {
    if (write) throw new ApiError(409);
    if (!available) throw new ApiError(503);
    return initial;
  });
  t.after(() => sync.stop());
  await sync.sync();
  sync.change(plan("Local"));
  await sync.sync();
  available = false;
  await sync.reload();
  assert.match(latest().status, /Reload failed/);
  assert.deepEqual(latest().data, plan("Local"));
  assert.equal(latest().conflict, true);
  available = true;
  await sync.reload();
  assert.deepEqual(latest().data, initial.data);
  assert.equal(sync.unsaved, false);
});

test("native backups restore early daily notes while still excluding old applications", () => {
  const data = { days: { "2026-11-20": { memo: "Keep this note" } }, jobs: [] };
  assert.deepEqual(readBackup(serializeBackup(data)), data);
  const old = { ...job, applied: "2026-11-20" };
  assert.deepEqual(readBackup(JSON.stringify({ ...data, lifeosVersion: 1, jobs: [old] })), data);
});
