import assert from "node:assert/strict";
import { test } from "node:test";
import { rememberPick, takePick } from "@/app/matchup/pendingPick";

test("a Google sign-in handoff restores just the matching guest pick once", t => {
  let raw: string | null = null;
  const original = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "sessionStorage", original);
    else Reflect.deleteProperty(globalThis, "sessionStorage");
  });
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    value: {
      setItem: (_key: string, value: string) => { raw = value; },
      removeItem: () => { raw = null; },
      getItem: () => raw,
    },
  });
  const when = Date.now();
  for (const choice of ["left", "right", "tie"] as const) {
    rememberPick("first", choice);
    assert.equal(takePick("first"), choice);
    assert.equal(takePick("first"), null);
  }
  rememberPick("first", "right");
  assert.equal(takePick("second"), null);
  raw = "not JSON";
  assert.equal(takePick("first"), null);
  raw = JSON.stringify({ token: "first", choice: "other", expires: when + 60000 });
  assert.equal(takePick("first"), null);
  rememberPick("first", "tie");
  t.mock.method(Date, "now", () => when + 16 * 60000);
  assert.equal(takePick("first"), null);

  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    get() { throw new Error("Storage blocked"); },
  });
  assert.doesNotThrow(() => rememberPick("first", "left"));
  assert.equal(takePick("first"), null);
});
