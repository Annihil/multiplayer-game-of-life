import { applyFrame, createReplica, type Action, type Notice, type Replica } from "../shared/protocol";

type Handlers = {
  onNotice: (notice: Notice) => void;
  onFrame: (state: Replica, changes: "all" | number[], previousPopulation: number) => void;
  onPause: (reason: "Syncing" | "Reconnecting") => void;
};

export function connect({ onNotice, onFrame, onPause }: Handlers) {
  const protocol = location.protocol === "https:" ? "wss" : "ws";
  let socket: WebSocket;
  let state: Replica | undefined;
  let retry = 250;
  let timeout: ReturnType<typeof setTimeout>;

  function send(action: Action) {
    if (state?.sequence === undefined || socket.readyState !== WebSocket.OPEN) return false;
    socket.send(JSON.stringify(action));
    return true;
  }

  function receive(data: string | ArrayBuffer) {
    if (typeof data === "string") {
      let notice: Notice;
      try {
        notice = JSON.parse(data);
      } catch {
        return;
      }
      if (!notice?.type) return;
      if (notice.type === "welcome") state = createReplica(notice.width * notice.height);
      onNotice(notice);
      return;
    }
    if (!state) return;
    const previous = state.population;
    const changes = applyFrame(state, data);
    if (changes === undefined) {
      // A missing sequence blocks further input and deltas until a snapshot arrives.
      if (send({ type: "resync" })) {
        state.sequence = undefined;
        onPause("Syncing");
      }
      return;
    }
    clearTimeout(timeout);
    timeout = setTimeout(reconnect, 4500);
    retry = 250;
    onFrame(state, changes, previous);
  }

  function open() {
    socket = new WebSocket(`${protocol}://${location.host}/ws`);
    socket.binaryType = "arraybuffer";
    timeout = setTimeout(reconnect, 8000);
    socket.onclose = reconnect;
    socket.onmessage = event => receive(event.data);
  }

  function reconnect() {
    clearTimeout(timeout);
    socket.onmessage = socket.onclose = null;
    socket.close();
    state = undefined;
    onPause("Reconnecting");
    setTimeout(open, retry);
    retry = Math.min(5000, retry * 2);
  }

  open();
  return send;
}
