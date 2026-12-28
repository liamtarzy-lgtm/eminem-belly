import assert from "node:assert/strict";
import { test } from "node:test";
import { signInReturnPath } from "@/lib/site";

test("sign-in returns to the same ranking and keeps only local paths", () => {
  for (const next of [
    "/share/owner?list=a%3A1&request=example_ref1#rest",
    "/share/owner/shows/signature?request=example_ref1",
    "/matchup/abcd1234",
    "/matchup/new?kind=shows&left=tt2802850%3As2&right=tt2802850%3As1",
    "/friends",
    "/list",
  ]) {
    assert.equal(signInReturnPath(next), next);
  }
  for (const next of [
    null, "", "https://example.org", "//example.org", "/\\example.org",
    "/\n/example.org", "/a/..//example.org", "/a/%2e%2e//example.org",
  ]) {
    assert.equal(signInReturnPath(next), null);
  }
});
