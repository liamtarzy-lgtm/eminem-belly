import assert from "node:assert/strict";
import { test } from "node:test";
import { screenDestination } from "@/lib/screen/navigation";

const guest = { userId: "guest_example", isGuest: true };
const account = { userId: "owner", isGuest: false };

test("guests can rank immediately and return to their list or tiers after Google sign-in", () => {
  for (const kind of ["books", "movies", "shows"] as const) {
    for (const viewer of [null, guest]) {
      assert.equal(screenDestination(kind, {}, viewer).signInNext, null);
      for (const view of ["list", "tiers"]) {
        const params = { view, genre: "sci-fi" };
        const gate = screenDestination(kind, params, viewer);
        assert.equal(gate.accountId, null);
        assert.equal(gate.signInNext, `/${kind}?view=${view}${kind === "books" ? "" : "&genre=Sci-Fi"}`);
        const signedIn = screenDestination(kind, params, account);
        assert.equal(signedIn.signInNext, null);
        assert.equal(signedIn.accountId, account.userId);
        assert.equal(signedIn.view, view);
      }
    }
  }
});

test("unknown views fall back to ranking and unknown genre inputs stay out of the return URL", () => {
  const invalid = screenDestination("movies", { view: "bad", genre: "Drama" }, guest);
  assert.equal(invalid.view, null);
  assert.equal(invalid.signInNext, null);
  assert.equal(screenDestination("shows", { view: "tiers", genre: "Drama&next=example" }, guest).signInNext,
    "/shows?view=tiers");
});
