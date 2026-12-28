import type { Server as HttpServer } from 'node:http';
import { Server, matchMaker } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { StrKey } from '@stellar/stellar-sdk';
import express, { type Application, type NextFunction, type Request, type Response } from 'express';
import { CLASS_IDS, LOOKS, type PublicConfig, type SeatRequest } from '@arena/shared';
import type { Chain } from './money/chain.ts';
import type { Journal } from './money/journal.ts';
import type { Keeper } from './money/keeper.ts';
import { Lobby, type Services } from './rooms/lobby.ts';
import type { RelayRequest } from './rooms/relay.ts';
import { ArenaRoom, type RoomOptions } from './rooms/room.ts';

export interface GameOptions {
  http: HttpServer;
  port: number;
  chain: Chain;
  journal: Journal;
  keeper: Keeper;
  stake: bigint;
  relay: (request: RelayRequest) => Promise<{ hash: string }>;
  config: PublicConfig;
}

export interface Game {
  lobby: Lobby;
  stop: () => Promise<void>;
}

const wallet = (v: unknown): v is string => typeof v === 'string' && (StrKey.isValidContract(v) || StrKey.isValidEd25519PublicKey(v));

function readSeatRequest(body: Partial<SeatRequest> | undefined): SeatRequest {
  if (!body || !wallet(body.wallet) || !CLASS_IDS.includes(body.cls!) || !LOOKS.includes(body.look!)) {
    throw new Error('A seat needs a wallet, a class and a look.');
  }
  return { wallet: body.wallet, cls: body.cls!, look: body.look! };
}

/**
 * The web page is served from elsewhere, so every answer allows other origins. The match server
 * library answers browsers' preflight requests for all routes, so it has to know this too.
 */
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET, POST' };
const allowOrigins = (_req: Request, res: Response, next: NextFunction) => {
  res.set(CORS);
  next();
};

function routes(app: Application, options: GameOptions, lobby: Lobby) {
  const { journal, config, relay } = options;
  const answer = (work: (req: Request) => unknown) => async (req: Request, res: Response) => {
    try {
      const result = await work(req);
      if (result === null) res.status(404).json({ error: 'Not found.' });
      else res.json(result);
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : String(error) });
    }
  };
  app.use('/api', allowOrigins, express.json({ limit: '200kb' }));
  app.get('/api/config', answer(() => config));
  app.post('/api/seats', answer((req) => lobby.reserve(readSeatRequest(req.body))));
  app.get('/api/rooms', answer(() => journal.rooms()));
  app.get('/api/rooms/:room', answer((req) => journal.history(String(req.params.room))));
  app.post('/api/relay', async (req: Request, res: Response) => {
    try {
      const { hash } = await relay(req.body as RelayRequest);
      res.json({ success: true, data: { hash, status: 'confirmed' } });
    } catch (error) {
      res.status(400).json({ success: false, error: error instanceof Error ? error.message : String(error) });
    }
  });
}

/** Starts the web API and the match rooms on one port. */
export async function startGame(options: GameOptions): Promise<Game> {
  const { chain, journal, keeper, stake } = options;
  const services: Services = {
    chain, journal, keeper, stake,
    async open(code) {
      const { roomId } = await matchMaker.createRoom('arena', { code, lobby, services } satisfies RoomOptions as never);
      return matchMaker.getLocalRoomById(roomId) as ArenaRoom;
    },
  };
  const lobby = new Lobby(services);
  keeper.onBroken = (code, reason) => {
    console.error(`[server] Stellar refused a report of room ${code}, ending the match: ${reason.slice(0, 300)}`);
    keeper.drop(code);
    for (const room of lobby.rooms) if (room.code === code) void room.incident();
  };
  const server = new Server({
    greet: false,
    gracefullyShutdown: false,
    transport: new WebSocketTransport({ server: options.http, pingInterval: 5000, pingMaxRetries: 3 }),
    express: (app: Application) => routes(app, options, lobby),
  });
  Object.assign(matchMaker.controller, { getCorsHeaders: () => ({ ...CORS, 'Access-Control-Allow-Credentials': 'false' }) });
  server.define('arena', ArenaRoom);
  await server.listen(options.port);
  return {
    lobby,
    async stop() {
      await lobby.shutDown();
      await server.gracefullyShutdown(false);
    },
  };
}
