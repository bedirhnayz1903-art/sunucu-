// Asfalt Firarisi aracı sunucusu: aynı koddaki oyuncuların paketlerini birbirine iletir.
const http = require("http");
const { WebSocketServer } = require("ws");

const rooms = new Map(); // kod -> { peers: Map(id -> soket), locked }
const web = http.createServer((req, res) => {
  if (req.url !== "/bul") return res.end("ok");
  // rastgele katılma: yeri olan, başlamamış açık bir odanın kodunu döner
  const open = [...rooms].filter(([, r]) => r.open && !r.locked && r.peers.size < 4);
  res.end(open.length ? open[Math.floor(Math.random() * open.length)][0] : "");
});
const wss = new WebSocketServer({ server: web, maxPayload: 65536 });
const tell = (ws, msg) => ws && ws.readyState === 1 && ws.send(JSON.stringify(msg));

wss.on("connection", (ws, req) => {
  const q = new URL(req.url, "http://x").searchParams;
  const code = q.get("oda") || "";
  const host = q.get("rol") === "kur";
  let room = rooms.get(code);
  if (!/^\d{4,8}$/.test(code) || (host ? room : !room || room.locked || room.peers.size >= 4))
    return ws.close(4000, "oda yok veya dolu");
  if (host) rooms.set(code, (room = { peers: new Map(), locked: false, open: q.get("acik") === "1" }));
  let id = 1;
  if (!host) do id = 2 + Math.floor(Math.random() * 2e9); while (room.peers.has(id));
  room.peers.set(id, ws);
  tell(ws, { t: "id", id });
  if (!host) tell(room.peers.get(1), { t: "in", id });

  ws.on("message", (data, binary) => {
    if (!binary) {
      const text = data.toString();
      if (id === 1 && text === "kilit") room.locked = true;
      if (id === 1 && text.startsWith("at:")) room.peers.get(Number(text.slice(3)))?.close();
      return;
    }
    if (data.length < 6) return;
    const target = data.readInt32LE(0);
    data.writeInt32LE(id, 0); // alıcı göndereni görür
    for (const [pid, peer] of room.peers) {
      // oyuncular yalnız kurucuyla konuşur; kurucu herkese gönderebilir
      const wanted = id !== 1 ? pid === 1 : target === 0 || target === pid || (target < 0 && pid !== -target);
      if (pid !== id && wanted && peer.readyState === 1) peer.send(data);
    }
  });

  ws.on("close", () => {
    room.peers.delete(id);
    if (id === 1) {
      for (const peer of room.peers.values()) peer.close();
      rooms.delete(code);
    } else tell(room.peers.get(1), { t: "out", id });
  });
  ws.on("error", () => {});
});

web.listen(process.env.PORT || 8080);
