import { test } from "node:test";
import assert from "node:assert/strict";
import { detectSponsorship } from "./sponsorship.ts";

test("detectSponsorship: explicit offers -> yes", () => {
  assert.equal(detectSponsorship("Visa sponsorship is available for the right candidate."), "yes");
  assert.equal(detectSponsorship("We are happy to offer Skilled Worker visa sponsorship."), "yes");
  assert.equal(detectSponsorship("H-1B sponsorship provided."), "yes");
});

test("detectSponsorship: explicit refusals -> no (decisive)", () => {
  assert.equal(detectSponsorship("No visa sponsorship for this role."), "no");
  assert.equal(detectSponsorship("Unfortunately we cannot provide sponsorship."), "no");
  assert.equal(detectSponsorship("This role does not offer visa sponsorship."), "no");
  assert.equal(detectSponsorship("You must have the right to work without sponsorship."), "no");
});

test("detectSponsorship: a refusal anywhere beats a positive mention", () => {
  assert.equal(
    detectSponsorship("Visa sponsorship may be discussed, but we are not able to sponsor for this position."),
    "no",
  );
});

test("detectSponsorship: silence -> unknown (the common case)", () => {
  assert.equal(detectSponsorship("We are hiring an embedded engineer. Great team, good pay."), "unknown");
  assert.equal(detectSponsorship(""), "unknown");
});

test("detectSponsorship: non-immigration 'sponsor' is ignored", () => {
  assert.equal(detectSponsorship("We are a proud sponsor of the local marathon."), "unknown");
  assert.equal(detectSponsorship("Manage sponsored ad campaigns across channels."), "unknown");
});
