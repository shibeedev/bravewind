# Untitled Arena

A real-time PvP extraction game in the browser where every kill moves money, and every movement of
money is a public record on Stellar.

Ten fighters share one village full of the undead. Each brings 10 XLM. Kill somebody and you carry
theirs as well. Only what you carry out through the one open exit is yours, and the richest player is
shown to everybody on the map.

It runs on the Stellar **test network**, with test XLM.

## How to run

You need [Node.js](https://nodejs.org) 24 or newer and a current Chrome.

```bash
npm install
npm start
```

Open <http://localhost:8080>. The first start takes about half a minute longer: it creates test
accounts, funds them and deploys an own copy of the contract. No keys, accounts or extensions to set
up.

**Playing alone:** a match needs two players. Open <http://localhost:8080/?player=2> in a second
window. It gets its own wallet, so you can fight yourself.

**Playing on several computers of one network:** start it with `npm start -- --lan` and open the
address it prints on the others. Browsers allow passkeys only on safe pages, so each of the others
needs this once: open `chrome://flags/#unsafely-treat-insecure-origin-as-secure`, enter that address,
choose Enabled and relaunch. The bare IP address does not work, passkeys need a name.

## How to play

| | |
|---|---|
| `W` `A` `S` `D` | walk |
| Mouse, left button | aim, attack |
| `Q` | skill of your class |
| `E` `R` | skills found on the way |
| `Space` | ultimate, from level 6 |
| `F` | pick up, open a chest |
| `C` | drink a healing potion |
| Wheel | zoom |

1. Sign in with fingerprint or face. That creates a Stellar wallet with test money in it. If you
   already use the Varial wallet, switch it to Test Net and enter with your own address instead.
2. Choose Warrior, Archer or Mage and stake 10 XLM. This is the only thing you ever confirm.
3. You are protected for 3 minutes, unless you attack another player first. Use the time: monsters
   give levels, gear and skills. Every house can be entered, and more than half of them hold a chest
   with a weapon, a skill or a healing potion.
4. Kill, rob, or hide. Killing a player gives you everything they carry at once. Nobody outside sees
   who is in a house or in the tall grass, until they attack or get hit.
5. Three exits, one of them open, a different one every 3 minutes. Stand in it for 10 seconds
   without being hit and the contract pays your wallet, less a 5% fee.

Die and you lose it all. Killed by a monster, your purse stays on the ground for whoever finds it. If
nobody does, you get it back when the room closes, less the same 5%.

## What Stellar does here

The [escrow contract](contracts/escrow/src/lib.rs) holds every stake. It can do four things and
nothing else: take a stake, move money between fighters of one room, pay out on the way out, and
give money back.

- **The match server cannot take money out.** It reports who killed whom. Whatever it reports, money
  can only go to a wallet that staked in that room, plus the announced 5% on the way out.
- **The match server can vanish.** After 10 minutes of silence everybody can take back their last
  recorded balance without it, free of charge.
- **One wallet cannot stop the others.** An account can refuse money on purpose. Its share then waits
  in the contract, for that wallet alone, and everybody else is paid as usual.
- **Nobody sneaks into a room.** A stake needs the server's signature under that very place, so
  strangers cannot fill rooms behind its back.
- **Everybody can check.** Each stake, kill, pick-up, exit and refund is a transaction. When a room
  closes, its history page opens with a link to each of them. Not earlier: it would tell who carries what.
- **Nobody needs to know it is a blockchain.** The wallet is a smart account that opens with a
  passkey, and fees are sponsored. The key stays on the player's device, or in their Varial wallet.

The stake can be any Stellar token. It is chosen when the contract is deployed.

### On the test network

Contract: [`CBFFYFH46DZR3IYC5ZIUO3DP33Y5ES2RDAQWD5TXPOA3KOGXG25KA2XW`](https://stellar.expert/explorer/testnet/contract/CBFFYFH46DZR3IYC5ZIUO3DP33Y5ES2RDAQWD5TXPOA3KOGXG25KA2XW)

One transaction of each kind, from our test matches:

| | What moved |
|---|---|
| [Stake](https://stellar.expert/explorer/testnet/tx/0c4f2bad317db795bb045a0ec2b06b7a0e16152a83f52457f7a059c36e427c87) | 10 XLM go from a player to the contract |
| [Kill](https://stellar.expert/explorer/testnet/tx/f44f6e7b8972430ad074ea1eee2094d308ad4ba9827c3e6effddcd630b2672e1) | the victim's balance moves to the killer |
| [Death by monster](https://stellar.expert/explorer/testnet/tx/cf74c5a39461a0272bd5a512073efbfd1a2c4a06b76ea07b42e9b9b9b2466a56) | the balance lies on the ground |
| [Pick-up](https://stellar.expert/explorer/testnet/tx/6df77a13cefd2352ada6208881cb2e830545336246c865b9016406b2e6a26a31) | a dropped balance moves to the finder |
| [Exit](https://stellar.expert/explorer/testnet/tx/1decbf5b8de3999d040a1285c618c298fa4a6d68ed36a6d5202c81e547d0d45d) | 19 XLM to the winner's wallet, 1 XLM fee |
| [Refund](https://stellar.expert/explorer/testnet/tx/3363deb5c6ba67056b861c0885abaa9e1f948fd4226ba9f901d0965f1763eab4) | a cancelled wait, 10 XLM back |
| [Taken back without the server](https://stellar.expert/explorer/testnet/tx/f7d8090e780aaf18848af619be806fbce3fff578551bd08617520c306511b72c) | after ten silent minutes, 10 XLM back |

## How it is built

| Folder | What it is |
|---|---|
| [`contracts/escrow`](contracts/escrow) | The Soroban contract, in Rust |
| [`shared`](shared) | Rules, numbers, map and movement, used by server and browser alike |
| [`server`](server) | The match server: simulation at 30 steps a second, rooms, and the ordered queue of payments |
| [`web`](web) | The browser game: WebGPU with a WebGL 2 fallback |

- **What you may not know, you are not sent.** The server builds every snapshot for one player.
  Nobody's money or level is in it but your own, and no position of anyone out of sight, except the
  one exposed player.
- **Your own steps do not wait for the network.** The browser runs the same movement code as the
  server and corrects itself when the answer arrives.
- **Money keeps its order.** Payments go to the chain one after the other. You are paid only after
  every kill and pick-up before it is on record.
- **A lost connection saves nobody.** The fighter stays where it is and can be hit. Come back within
  2 minutes and you play on, also after closing the tab.

### Tests

```bash
npm test                 # rules, fights, rooms, payments
npm run typecheck
npm run test:contract    # needs Rust
```
