// WebSocket transport to the Cloudflare game server (/ws), shaped like the slice of socket.io-client the app uses.
// Reconnects after drops; if the server can't be reached at all it switches to the in-browser offline server (bots).
type Fn = (...a: any[]) => void;
interface LocalSock { on(ev: string, fn: Fn): unknown; off(ev: string, fn?: Fn): unknown; emit(ev: string, ...a: any[]): unknown; removeAllListeners(): unknown }

export interface NetSock {
  id: string;
  connected: boolean;
  offline: boolean;
  on(ev: string, fn: Fn): NetSock;
  off(ev: string, fn?: Fn): NetSock;
  emit(ev: string, ...args: any[]): NetSock;
  removeAllListeners(): NetSock;
  goOffline(): void;
}

export function createWsSocket(url: string, makeOffline: () => LocalSock): NetSock {
  const listeners = new Map<string, Set<Fn>>();
  const acks = new Map<number, Fn>();
  let seq = 0, ws: WebSocket | null = null, local: LocalSock | null = null, everConnected = false, tries = 0;
  const fire = (ev: string, ...a: unknown[]) => { for (const f of [...(listeners.get(ev) ?? [])]) f(...a); };
  const LOCAL_EVENTS = (ev: string) => ev !== 'connect' && ev !== 'disconnect' && ev !== 'netmode' && ev !== 'stats';

  const sock: NetSock = {
    id: '',
    connected: false,
    offline: false,
    on(ev, fn) {
      let s = listeners.get(ev);
      if (!s) listeners.set(ev, (s = new Set()));
      s.add(fn);
      if (local && LOCAL_EVENTS(ev)) local.on(ev, fn);
      return sock;
    },
    off(ev, fn) { if (fn) listeners.get(ev)?.delete(fn); else listeners.delete(ev); local?.off(ev, fn); return sock; },
    removeAllListeners() { for (const k of [...listeners.keys()]) if (k !== 'snap') listeners.delete(k); local?.removeAllListeners(); return sock; },
    emit(ev, ...args) {
      if (local) { local.emit(ev, ...args); return sock; }
      if (!ws || ws.readyState !== WebSocket.OPEN || !sock.connected) return sock;
      const msg: { e: string; a: unknown[]; k?: number } = { e: ev, a: args };
      if (typeof args[args.length - 1] === 'function') { const k = ++seq; acks.set(k, args.pop() as Fn); msg.k = k; }
      ws.send(JSON.stringify(msg));
      return sock;
    },
    goOffline() {
      if (local) return;
      const old = ws; ws = null;
      try { old?.close(); } catch { /* already closed */ }
      local = makeOffline();
      sock.offline = true; sock.connected = true;
      for (const [ev, fns] of listeners) if (LOCAL_EVENTS(ev)) for (const f of fns) local.on(ev, f);
      fire('netmode', 'offline');
      fire('connect');
    },
  };

  const connect = () => {
    if (local) return;
    tries++;
    let s: WebSocket;
    try { s = new WebSocket(url); } catch { sock.goOffline(); return; }
    ws = s;
    const timer = setTimeout(() => { if (ws === s && !sock.connected) s.close(); }, 5000);
    s.onmessage = (ev) => {
      let m: { e?: string; a?: unknown[]; r?: number };
      try { m = JSON.parse(ev.data as string); } catch { return; }
      if (typeof m.r === 'number') { const f = acks.get(m.r); acks.delete(m.r); f?.(...(m.a ?? [])); return; }
      if (m.e === 'connect') { clearTimeout(timer); everConnected = true; tries = 0; sock.connected = true; fire('netmode', 'online'); fire('connect'); return; }
      if (m.e) fire(m.e, ...(m.a ?? []));
    };
    s.onclose = () => {
      clearTimeout(timer);
      if (ws !== s) return;
      const was = sock.connected;
      sock.connected = false;
      acks.clear();
      if (was) fire('disconnect');
      if (!everConnected && tries >= 2) { sock.goOffline(); return; }
      setTimeout(connect, Math.min(8000, 700 * 2 ** Math.min(tries, 4)));
    };
  };
  connect();
  return sock;
}
