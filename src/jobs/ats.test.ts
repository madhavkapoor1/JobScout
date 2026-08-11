import { test } from "node:test";
import assert from "node:assert/strict";
import { atsKeywordGaps } from "./ats.ts";

test("atsKeywordGaps: flags emphasised posting terms missing from the résumé", () => {
  const desc =
    "We need strong Kubernetes and Terraform experience. Kubernetes clusters, Terraform modules, " +
    "and Terraform pipelines are core. Python is a plus.";
  const resume = "Experienced engineer skilled in Python and AWS.";
  const { missing } = atsKeywordGaps(desc, resume);
  assert.ok(missing.some((m) => /terraform/i.test(m)), `expected terraform in ${missing.join(",")}`);
  assert.ok(missing.some((m) => /kubernetes/i.test(m)));
  // Python IS in the résumé, so it must not be reported as missing.
  assert.ok(!missing.some((m) => /^python$/i.test(m)));
});

test("atsKeywordGaps: word-boundary — 'go' in résumé isn't matched by 'goal'", () => {
  const desc = "Go Go Go backend services. Go concurrency required.";
  const resume = "I pursue every goal with rigor."; // 'goal' must not count as 'go'
  const { missing } = atsKeywordGaps(desc, resume);
  assert.ok(missing.some((m) => /^go$/i.test(m)));
});

test("atsKeywordGaps: everything covered -> empty gaps, high score", () => {
  const desc = "Python Python Django Django REST REST APIs APIs.";
  const resume = "Python, Django, REST, APIs — all of it.";
  const r = atsKeywordGaps(desc, resume);
  assert.deepEqual(r.missing, []);
  assert.equal(r.score, 100);
});

test("atsKeywordGaps: boilerplate words are not surfaced", () => {
  const desc = "You will work with the team on responsibilities and requirements for the role.";
  const { missing } = atsKeywordGaps(desc, "");
  for (const junk of ["team", "role", "responsibilities", "requirements", "work", "will"]) {
    assert.ok(!missing.map((m) => m.toLowerCase()).includes(junk), `'${junk}' should be filtered`);
  }
});

test("atsKeywordGaps: empty description is a no-op", () => {
  assert.deepEqual(atsKeywordGaps("", "anything"), { missing: [], covered: 0, score: 100 });
});
