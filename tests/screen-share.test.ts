import assert from "node:assert/strict";
import { test } from "node:test";
import { screenSharePath, validScreenShare } from "@/lib/friends/screen-share";

test("public links are scoped to a signed-in owner and one category", () => {
  process.env.AUTH_SECRET = "test-secret-for-sharing";
  for (const kind of ["shows", "movies", "books"] as const) {
    const path = screenSharePath("alice", kind);
    const key = path.split("/").at(-1)!;
    assert.equal(path, `/share/alice/${kind}/${key}`);
    assert.equal(path, screenSharePath("alice", kind));
    assert.ok(validScreenShare("alice", kind, key));
    assert.equal(validScreenShare("bob", kind, key), false);
    assert.equal(validScreenShare("alice", kind === "shows" ? "movies" : "shows", key), false);
    assert.equal(validScreenShare("alice", "all", key), false);
    assert.equal(validScreenShare("alice", kind, key.slice(0, -1)), false);
    assert.equal(validScreenShare("alice", kind, "x".repeat(43)), false);
    assert.throws(() => screenSharePath("guest_123", kind));
  }
});
