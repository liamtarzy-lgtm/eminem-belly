export const trailerOrigin = "https://www.youtube-nocookie.com";

// The embedded player's PLAYING state is 1. Loading the iframe or requesting
// autoplay alone doesn't imply playback, especially in mobile browsers.
export function observeTrailer(frame: HTMLIFrameElement, played: () => void) {
  function listen() {
    const player = frame.contentWindow;
    player?.postMessage(JSON.stringify({ event: "listening" }), trailerOrigin);
    player?.postMessage(JSON.stringify({
      event: "command", func: "addEventListener", args: ["onStateChange"],
    }), trailerOrigin);
  }
  function receive(message: MessageEvent) {
    if (message.origin !== trailerOrigin || !message.source || message.source !== frame.contentWindow) return;
    if (typeof message.data !== "string") return;
    let payload;
    try {
      payload = JSON.parse(message.data);
    } catch {
      return;
    }
    if ((payload?.event === "onStateChange" && payload.info === 1) ||
        (["initialDelivery", "infoDelivery"].includes(payload?.event) && payload.info?.playerState === 1)) {
      stop();
      played();
    }
  }
  function stop() {
    frame.removeEventListener("load", listen);
    window.removeEventListener("message", receive);
  }
  frame.addEventListener("load", listen);
  window.addEventListener("message", receive);
  return stop;
}
