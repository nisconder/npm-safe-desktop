// Compatibility transport for the optional Neutralino development build.
import fs from "node:fs";
import { close, invoke, supported } from "./engine.mjs";

const { nlPort, nlExtensionId, nlConnectToken, nlToken } = JSON.parse(fs.readFileSync(0, "utf8"));
const ws = new WebSocket(`ws://localhost:${nlPort}?extensionId=${nlExtensionId}&connectToken=${nlConnectToken}`);
const send = (event, data) => ws.send(JSON.stringify({
  id: crypto.randomUUID(), method: "app.broadcast", accessToken: nlToken, data: { event, data },
}));

ws.onopen = () => send("engineReady", {});
ws.onclose = () => { close(); process.exit(0); };
ws.onmessage = async event => {
  const { event: method, method: reply, data } = JSON.parse(event.data);
  if (reply || !supported(method)) return;
  const requestId = data?._requestId ?? crypto.randomUUID();
  try { send(method + ":response", { requestId, result: await invoke(method, data ?? {}) }); }
  catch (err) { send(method + ":error", { requestId, message: err.message || "Engine error" }); }
};
