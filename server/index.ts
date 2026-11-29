import express from 'express';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import { initDb, loadOrCreate, save, topPlayers } from './db';
import { createHub, type HubIo, type HubSocket } from './hub';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: process.env.CLIENT_ORIGIN ?? '*' } });
const hub = createHub(io as unknown as HubIo, { loadOrCreate, save, topPlayers, claimName: async (_p, n) => n });
io.on('connection', (s) => hub.onConnection(s as unknown as HubSocket));

app.get('/health', (_req, res) => res.json({ ok: true, ...hub.stats() }));
const dist = path.resolve(__dirname, '../client/dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/socket\.io).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const PORT = Number(process.env.PORT ?? 3001);
initDb().then(() => server.listen(PORT, () => console.log(`HUSSS HUSS ARENA server on :${PORT}`)));
