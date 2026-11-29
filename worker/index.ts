// Cloudflare Worker entry: static game files come from the assets binding; /ws goes to the Arena game server.
import type { Env } from './arena';
export { Arena } from './arena';

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === '/ws') {
      if (req.headers.get('Upgrade') !== 'websocket') return new Response('expected websocket', { status: 426 });
      return env.ARENA.get(env.ARENA.idFromName('arena-v1')).fetch(req);
    }
    return env.ASSETS.fetch(req);
  },
} satisfies ExportedHandler<Env>;
