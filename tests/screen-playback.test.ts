import assert from "node:assert/strict";
import { test } from "node:test";
import { observeTrailer, trailerOrigin } from "@/lib/screen/playback";

test("preview events require actual playback in the requested iframe, once per open", (t) => {
  const host = new EventTarget();
  Object.defineProperty(globalThis, "window", { configurable: true, value: host });
  t.after(() => Reflect.deleteProperty(globalThis, "window"));
  const sent: string[] = [];
  const player = {
    postMessage: (message: string, origin: string) => {
      assert.equal(origin, trailerOrigin);
      sent.push(JSON.parse(message).event);
    },
  };
  const frame = Object.assign(new EventTarget(), { contentWindow: player });
  const played = t.mock.fn();
  const observe = () => observeTrailer(frame as unknown as HTMLIFrameElement, played);
  function receive(data: string, origin = trailerOrigin, source: object = player) {
    host.dispatchEvent(Object.assign(new Event("message"), { origin, source, data }));
  }

  const close = observe();
  frame.dispatchEvent(new Event("load"));
  assert.deepEqual(sent, ["listening", "command"]);
  const playing = JSON.stringify({ event: "onStateChange", info: 1 });
  receive(playing, "https://example.com");
  receive(playing, trailerOrigin, {});
  receive("no JSON");
  receive("null");
  receive(JSON.stringify({ event: "onReady", info: 1 }));
  receive(JSON.stringify({ event: "onStateChange", info: 3 }));
  assert.equal(played.mock.callCount(), 0);
  receive(playing);
  receive(playing);
  assert.equal(played.mock.callCount(), 1);
  close();

  const cancel = observe();
  cancel();
  receive(playing);
  assert.equal(played.mock.callCount(), 1);
  const finish = observe();
  receive(JSON.stringify({ event: "initialDelivery", info: { playerState: 1 } }));
  assert.equal(played.mock.callCount(), 2);
  finish();
});
