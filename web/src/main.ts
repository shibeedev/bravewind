import { loadConfig } from './app/api.ts';
import { Wallet } from './app/wallet.ts';
Object.assign(window, { loadConfig, Wallet });
