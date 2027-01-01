import type { Server as HttpServer } from 'node:http';
import { Server, matchMaker } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { StrKey } from '@stellar/stellar-sdk';
import express, { type Application, type NextFunction, type Request, type Response } from 'express';
import { CLASS_IDS, cleanName, readLook, type PublicConfig, type SeatRequest } from '@arena/shared';
import type { Chain } from './money/chain.ts';
import type { Journal } from './money/journal.ts';
import type { Keeper } from './money/keeper.ts';
import type { BotOptions } from './rooms/bot.ts';
import { Lobby, type Services } from './rooms/lobby.ts';
import { giveBackLateStakes } from './money/recovery.ts';
import type { RelayRequest, SeatCheck } from './rooms/relay.ts';
import { ArenaRoom, type RoomOptions } from './rooms/room.ts';

export interface GameOptions {
  http: HttpServer;
  port: number;
  chain: Chain;
  journal: Journal;
  keeper: Keeper;
  stake: bigint;
  relay: (request: RelayRequest, seat: SeatCheck) => Promise<{ hash: string }>;
  config: PublicConfig;
  /** Without this nobody waits for a bot. */
  bot?: BotOptions;
  /** Seats and paid calls one address may ask for. */
  perMinute?: number;
  /** Places one address may hold without having paid. */
  unpaid?: number;
}

export interface Game {
  lobby: Lobby;
  stop: () => Promise<void>;
}

const wallet = (v: unknown): v is string => typeof v === 'string' && (StrKey.isValidContract(v) || StrKey.isValidEd25519PublicKey(v));

function readSeatRequest(body: Partial<SeatRequest> | undefined): SeatRequest {
  const [name, look] = [cleanName(body?.name), readLook(body?.look)];
  if (!body || !wallet(body.wallet) || !CLASS_IDS.includes(body.cls!) || !name || !look) {
    throw new Error('A seat needs a wallet, a class, a name and a look.');
  }
  return { wallet: body.wallet, cls: body.cls!, name, look, previous: typeof body.previous === 'string' ? body.previous : undefined };
}

const MINUTE = 60_000;
const LATE_STAKES_EVERY = 5 * MINUTE;

/** Turns an address away that asks too often. */
function atMost(perMinute: number) {
  let counts = new Map<string, number>();
  setInterval(() => (counts = new Map()), MINUTE).unref();
  return (req: Request, res: Response, next: NextFunction) => {
    const from = req.ip ?? '';
    const count = (counts.get(from) ?? 0) + 1;
    counts.set(from, count);
    if (count > perMinute) res.status(429).json({ error: 'Too many requests. Wait a minute.' });
    else next();
  };
}

/**
 * The web page may be served from anywhere, so every origin is welcome. Nothing here relies on
 * cookies: a seat needs its ticket and money needs the player's own signature.
 */
const corsFor = (headers: Headers) => ({
  'Access-Control-Allow-Origin': headers.get('origin') ?? '*',
  'Access-Control-Allow-Headers': headers.get('access-control-request-headers') ?? '*',
  'Access-Control-Max-Age': '7200',
});

function routes(app: Application, options: GameOptions, lobby: Lobby) {
  const { journal, config, relay, perMinute = 40 } = options;
  const answer = (work: (req: Request) => unknown) => async (req: Request, res: Response) => {
    try {
      const result = await work(req);
      if (result === null) res.status(404).json({ error: 'Not found.' });
      else res.json(result);
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : String(error) });
    }
  };
  app.set('trust proxy', 'loopback');
  app.use('/api', express.json({ limit: '200kb' }));
  app.get('/api/config', answer(() => config));
  app.post('/api/seats', atMost(perMinute), answer((req) => lobby.reserve(readSeatRequest(req.body), req.ip ?? '')));
  app.get('/api/rooms', atMost(240), answer(() => journal.rooms()));
  app.get('/api/rooms/:room', atMost(240), answer((req) => journal.history(String(req.params.room))));
  app.get('/api/fighters/:code', atMost(240), answer((req) => journal.fighter(String(req.params.code))));
  app.post('/api/relay', atMost(perMinute), async (req: Request, res: Response) => {
    try {
      const { hash } = await relay(req.body as RelayRequest, (...seat) => lobby.isPromised(...seat));
      res.json({ success: true, data: { hash, status: 'confirmed' } });
    } catch (error) {
      res.status(400).json({ success: false, error: error instanceof Error ? error.message : String(error) });
    }
  });
}

/** Starts the web API and the match rooms on one port. */
export async function startGame(options: GameOptions): Promise<Game> {
  const { chain, journal, keeper, stake, bot, unpaid = 4 } = options;
  const services: Services = {
    chain, journal, keeper, stake, unpaid, bot,
    async open(code) {
      const { roomId } = await matchMaker.createRoom('arena', { code, lobby, services } satisfies RoomOptions as never);
      return matchMaker.getLocalRoomById(roomId) as ArenaRoom;
    },
  };
  const lobby = new Lobby(services);
  keeper.onBroken = (code, reason) => {
    console.error(`[server] Stellar refused a report of room ${code}, ending the match: ${reason.slice(0, 300)}`);
    for (const room of lobby.rooms) if (room.code === code) void room.incident(true);
    keeper.giveBackAll(code);
  };
  const server = new Server({
    greet: false,
    gracefullyShutdown: false,
    transport: new WebSocketTransport({ server: options.http, pingInterval: 5000, pingMaxRetries: 3 }),
    express: (app: Application) => routes(app, options, lobby),
  });
  matchMaker.controller.getCorsHeaders = corsFor;
  // Rooms are opened by the lobby alone, and entered with a ticket.
  matchMaker.controller.exposedMethods = ['joinById'];
  server.define('arena', ArenaRoom);
  await server.listen(options.port);
  let looking = false;
  const lateStakes = async () => {
    if (looking) return;
    looking = true;
    await giveBackLateStakes(chain, journal, keeper, (code) => [...lobby.rooms].some((r) => r.promised(code))).catch((error) =>
      console.warn('[server] Could not look for late stakes:', String(error).slice(0, 200)),
    );
    looking = false;
  };
  void lateStakes();
  const watch = setInterval(lateStakes, LATE_STAKES_EVERY);
  return {
    lobby,
    async stop() {
      clearInterval(watch);
      await lobby.shutDown();
      await server.gracefullyShutdown(false);
    },
  };
}
