import { io } from 'socket.io-client';
const s = io('http://localhost:3001', { transports: ['websocket'] });
let you = ''; let last: any = null; let n = 0;
s.on('connect', () => s.emit('hello', { name: 'Tester' }, (p: any) => { console.log('profile', p.name, p.level); s.emit('queue:join', { mode: process.argv[2] ?? 'royale', difficulty: 'hard' }); }));
s.on('lobby', (l: any) => l && console.log('lobby', l.slots.length, 'startsIn', l.startsIn));
s.on('match:start', (m: any) => { you = m.you; console.log('start', m); });
s.on('snap', (sn: any) => { last = sn; n++; if (n % 150 === 0) { const me = sn.players.find((p: any) => p.id === you); const ws = sn.players.filter((p: any) => p.w !== 'fists').length; console.log(`t=${sn.t} phase=${sn.phase} alive=${sn.alive} armed=${ws} zone=${sn.zone?.r} me hp=${me?.hp} st=${me?.st} y=${me?.y}`); }
  s.emit('input', { seq: n, mx: 0, mz: n % 60 < 30 ? 1 : 0, yaw: 0, pitch: 0, sprint: true, block: false, jump: n % 45 === 0, dash: false, slide: false, light: n % 10 === 0, heavy: false, ab1: n % 200 === 0, ab2: false, interact: n % 20 === 0 }); });
s.on('match:end', (r: any) => { console.log('END', r); process.exit(0); });
setTimeout(() => { console.log('timeout; last alive', last?.alive, 'kills', last?.players.map((p: any) => p.k).join(',')); process.exit(0); }, Number(process.argv[3] ?? 90) * 1000);
