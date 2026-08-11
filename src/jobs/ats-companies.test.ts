import { test } from "node:test";
import assert from "node:assert/strict";
import { ATS_PACKS, findPack } from "./ats-companies.ts";

test("ats packs: each pack has an id, label, and at least one handle", () => {
  for (const p of ATS_PACKS) {
    assert.ok(p.id && p.label && p.hint, `${p.id} needs id/label/hint`);
    const total = (p.handles.greenhouse?.length ?? 0) + (p.handles.lever?.length ?? 0) + (p.handles.ashby?.length ?? 0);
    assert.ok(total > 0, `${p.id} has no handles`);
  }
});

test("ats packs: ids unique and findable; handles are lowercase slugs", () => {
  assert.equal(new Set(ATS_PACKS.map((p) => p.id)).size, ATS_PACKS.length);
  assert.ok(findPack("tech"));
  assert.equal(findPack("nope"), undefined);
  for (const p of ATS_PACKS) {
    for (const h of [...(p.handles.greenhouse ?? []), ...(p.handles.lever ?? []), ...(p.handles.ashby ?? [])]) {
      assert.match(h, /^[a-z0-9-]+$/, `handle "${h}" should be a url slug`);
    }
  }
});
