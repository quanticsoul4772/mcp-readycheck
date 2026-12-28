// human-error-unauthorised.test.ts — the 401/403 branch, told apart from the
// generic 4xx refusal.
//
// Run: node --test tests/human-error-unauthorised.test.ts   (also runs under
// npm run test:pure)
//
// Why a second file. `tests/human-error.test.ts` matches the generic branch
// with /refused the request/, which is a substring of the unauthorised text
// ("Manufact refused the request as unauthorised") as well as of the generic
// one ("Manufact refused the request. Check the ids you passed"). Confirmed by
// mutation: sending 400, 409 and 422 down the 401/403 branch of humanError
// leaves that file entirely green. Nothing there executes 401 or 403 either.
// This file pins the two texts apart in both directions — the generic statuses
// must not acquire the unauthorised wording, and 401/403 must not fall back to
// the generic one.
//
// No network, no API key, no mocks: humanError is a pure function of the value
// it is handed, so every case here is a constructed error object.

import { strict as assert } from "node:assert";
import { describe, it } from "node:test";

import { humanError, ManufactApiError } from "#lib/manufact";

/**
 * A path lib/manufact.ts really requests — `fetchAudit` builds exactly this
 * shape, and it is the request whose failure the view surfaces on every
 * refresh.
 */
const PATH =
  "/api/v1/server-audits/a9f68f45-7160-4b30-8855-06399bd6aebb/audits/f1d2c3b4-0000-4a5b-8c9d-0123456789ab";

/** The raw message manufactFetch builds — it names both the status and the path. */
function rawFor(status: number): string {
  return `Manufact API returned ${status} for ${PATH}: upstream said so`;
}

function apiError(status: number): ManufactApiError {
  return new ManufactApiError(status, PATH, rawFor(status));
}

/**
 * What every rewritten ManufactApiError must satisfy, whatever its status:
 * no path, no HTTP status code, not the raw message, and something to act on.
 */
function assertScrubbed(text: string, status: number): void {
  const raw = rawFor(status);
  assert.equal(typeof text, "string");
  assert.ok(text.trim().length >= 20, `the rewrite for ${status} says almost nothing: ${text}`);
  assert.ok(!text.includes(PATH), `the request path survived the ${status} rewrite: ${text}`);
  assert.ok(
    !text.includes("/api/"),
    `a path fragment survived the ${status} rewrite: ${text}`,
  );
  assert.ok(
    !/\b\d{3}\b/.test(text),
    `an HTTP status code survived the ${status} rewrite: ${text}`,
  );
  assert.ok(
    !text.includes(String(status)),
    `the status ${status} survived its own rewrite: ${text}`,
  );
  assert.notEqual(text, raw, `the raw message for ${status} was passed straight through`);
}

/**
 * The discriminators.
 *
 * `/refused the request/` is deliberately not one of them: both texts contain
 * it, which is the hole this file exists to close. What actually separates them
 * is the word "unauthorised" plus the key-name remedy on one side, and the
 * ids remedy on the other.
 */
const UNAUTHORISED = /unauthoris(?:ed|ing)|unauthoriz(?:ed|ing)/i;
const KEY_REMEDY = /MANUFACT_API_KEY/;
const IDS_REMEDY = /\bids\b/i;

/** The statuses that must reach the generic 4xx fallback, not the 401/403 branch. */
const GENERIC_STATUSES = [400, 409, 422, 499];

/** The statuses that share the unauthorised branch. */
const UNAUTHORISED_STATUSES = [401, 403];

describe("humanError — the generic 4xx refusal is not the unauthorised one", () => {
  for (const status of GENERIC_STATUSES) {
    it(`${status} gets the ids remedy and no unauthorised wording`, () => {
      const text = humanError(apiError(status));

      assertScrubbed(text, status);
      assert.match(text, IDS_REMEDY, `a ${status} does not point at the ids: ${text}`);
      assert.match(
        text,
        /check|verify|confirm|make sure|try/i,
        `a ${status} offers no remedy: ${text}`,
      );
      assert.doesNotMatch(
        text,
        UNAUTHORISED,
        `a ${status} was rewritten as an authorisation failure: ${text}`,
      );
      assert.doesNotMatch(
        text,
        KEY_REMEDY,
        `a ${status} blames the API key: ${text}`,
      );
    });
  }
});

describe("humanError — 401 and 403", () => {
  for (const status of UNAUTHORISED_STATUSES) {
    it(`${status} says the request was unauthorised and names the key to check`, () => {
      const text = humanError(apiError(status));

      assertScrubbed(text, status);
      assert.match(
        text,
        UNAUTHORISED,
        `a ${status} is not described as an authorisation failure: ${text}`,
      );
      assert.match(
        text,
        KEY_REMEDY,
        `a ${status} does not name MANUFACT_API_KEY as the thing to check: ${text}`,
      );
      assert.doesNotMatch(
        text,
        IDS_REMEDY,
        `a ${status} fell through to the generic ids refusal: ${text}`,
      );
    });
  }

  it("401 and 403 are rewritten identically, and unlike every generic 4xx", () => {
    const unauthorised = UNAUTHORISED_STATUSES.map((s) => humanError(apiError(s)));
    assert.equal(unauthorised[0], unauthorised[1], "401 and 403 do not share a branch");

    for (const status of GENERIC_STATUSES) {
      const generic = humanError(apiError(status));
      assert.notEqual(
        generic,
        unauthorised[0],
        `${status} is rewritten exactly as 401/403 is`,
      );
    }
  });
});
