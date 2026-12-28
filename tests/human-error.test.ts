// human-error.test.ts — the humanError branches no suite executed.
//
// Run: node --test tests/human-error.test.ts   (also runs under npm run test:pure)
//
// Scope. `tests/self-audit-green.test.ts` T6 covers a 404, and T7 covers a 401
// plus the missing-key guidance; 403 shares the 401 branch but is executed by no
// test. Measured with `node --experimental-test-coverage`,
// the 429, >=500, generic-4xx and non-ManufactApiError branches were executed by
// no suite in this repository — not by test:pure and not by test:live, whose
// only API failures are a 404 and a MissingApiKeyError. This file executes them.
//
// No network, no API key, no mocks: humanError is a pure function of the value
// it is handed, so every case here is a constructed error object.

import { strict as assert } from "node:assert";
import { describe, it } from "node:test";

import { humanError, ManufactApiError } from "#lib/manufact";

/** A realistic request path, with a query string, as manufactFetch would pass. */
const PATH = "/api/v1/servers/a9f68f45-7160-4b30-8855-06399bd6aebb/audits?limit=1";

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

/** The three branches must be distinguishable, or a test passes on the wrong text. */
const RATE_LIMIT = /rate[- ]limit/i;
const API_FAILED = /failed to answer/i;
const GENERIC = /refused the request/i;

describe("humanError — 429", () => {
  it("says the server is being rate-limited and tells the caller to retry", () => {
    const text = humanError(apiError(429));

    assertScrubbed(text, 429);
    assert.match(text, RATE_LIMIT, `a 429 is not described as rate-limiting: ${text}`);
    assert.match(text, /try again/i, `a 429 offers no retry remedy: ${text}`);
    assert.doesNotMatch(text, API_FAILED, `a 429 was rewritten as a server failure: ${text}`);
    assert.doesNotMatch(text, GENERIC, `a 429 fell through to the generic refusal: ${text}`);
  });
});

describe("humanError — 5xx", () => {
  for (const status of [500, 503]) {
    it(`${status} reports that Manufact's API failed, with a retry remedy`, () => {
      const text = humanError(apiError(status));

      assertScrubbed(text, status);
      assert.match(text, API_FAILED, `a ${status} is not reported as an API failure: ${text}`);
      assert.match(text, /try again/i, `a ${status} offers no retry remedy: ${text}`);
      assert.doesNotMatch(
        text,
        RATE_LIMIT,
        `a ${status} was rewritten as rate-limiting: ${text}`,
      );
      assert.doesNotMatch(
        text,
        GENERIC,
        `a ${status} fell through to the generic refusal: ${text}`,
      );
    });
  }

  it("the boundary holds: 499 is generic, 500 is the API-failed text", () => {
    const below = humanError(apiError(499));
    const at = humanError(apiError(500));

    assertScrubbed(below, 499);
    assertScrubbed(at, 500);

    assert.match(below, GENERIC, `499 did not take the generic branch: ${below}`);
    assert.doesNotMatch(below, API_FAILED, `499 took the >= 500 branch: ${below}`);

    assert.match(at, API_FAILED, `500 did not take the >= 500 branch: ${at}`);
    assert.doesNotMatch(at, GENERIC, `500 took the generic branch: ${at}`);

    assert.notEqual(below, at, "499 and 500 are rewritten identically");
  });
});

describe("humanError — other 4xx", () => {
  for (const status of [400, 409, 422]) {
    it(`${status} gets the generic refusal with a remedy`, () => {
      const text = humanError(apiError(status));

      assertScrubbed(text, status);
      assert.match(text, GENERIC, `a ${status} is not the generic refusal: ${text}`);
      assert.match(
        text,
        /check|verify|confirm|make sure|try/i,
        `a ${status} offers no remedy: ${text}`,
      );
      assert.doesNotMatch(
        text,
        RATE_LIMIT,
        `a ${status} was rewritten as rate-limiting: ${text}`,
      );
      assert.doesNotMatch(
        text,
        API_FAILED,
        `a ${status} was rewritten as a server failure: ${text}`,
      );
    });
  }
});

describe("humanError — values that are not a ManufactApiError", () => {
  it("returns a plain Error's message unchanged", () => {
    const message = "fetch failed: getaddrinfo ENOTFOUND cloud.manufact.com";
    assert.equal(humanError(new Error(message)), message);
  });

  it("returns a subclass Error's message unchanged too", () => {
    class OddError extends Error {}
    const message = "the deployment has no active id";
    assert.equal(humanError(new OddError(message)), message);
  });

  it("stringifies a thrown non-Error value", () => {
    assert.equal(humanError("plain string rejection"), "plain string rejection");
    assert.equal(humanError(undefined), "undefined");
    assert.equal(humanError(null), "null");
    assert.equal(humanError(42), "42");
  });
});
