# Bravewind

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
address it prints on the others. Varial works there right away. Browsers allow passkeys only on safe
pages, so for those each of the others needs this once: open `chrome://flags/#unsafely-treat-insecure-origin-as-secure`, enter that address,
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

1. Enter with your Varial wallet, or with fingerprint or face, which makes a Stellar wallet for you.
   Either way you get test money. If Varial is on another network, the game shows how to switch and
   goes on by itself.
2. Choose Warrior, Archer or Mage and stake 10 XLM. This is the only thing you ever confirm.
3. You are protected for 3 minutes, unless you attack another player first. Use the time: monsters
   give levels, gear and skills. Every house can be entered, and more than half of them hold a chest
   with a weapon, a skill or a healing potion.
4. Kill, rob, or hide. Killing a player gives you everything they carry at once. Nobody outside sees
   who is in a house or in the tall grass, until they attack or get hit.
5. Three exits, one of them open, a different one every 3 minutes. Stand in it for 10 seconds
   without being hit and the contract pays your wallet, less a 5% fee.

Nobody stays longer than 90 minutes. Whoever is still inside then is paid as if they had left.

Die and you lose it all. Killed by a monster, your purse stays on the ground for whoever finds it. If
nobody does, you get it back when the room closes, or 90 minutes after your stake, less the same 5%.

## What Stellar does here

The [escrow contract](contracts/escrow/src/lib.rs) holds every stake. It can do four things and
nothing else: take a stake, move money between fighters of one room, pay out on the way out, and
give money back.

- **The match server cannot take money out.** It reports who killed whom. Whatever it reports, money
  can only go to a wallet that staked in that room, plus the announced 5% on the way out.
- **The match server can vanish.** After 10 minutes of silence everybody can take back their last
  recorded balance without it, free of charge.
- **It cannot sit on your money either.** Two hours after your stake you can take your balance back
  even while the server keeps reporting. Matches end well before that, so this is no way out of a
  lost fight.
- **One wallet cannot stop the others.** An account can refuse money on purpose. Its share then waits
  in the contract, for that wallet alone, and everybody else is paid as usual.
- **Nobody sneaks into a room.** A stake needs the server's signature under that very place, so
  strangers cannot fill rooms behind its back.
- **Everybody can check.** Each stake, kill, pick-up, exit and refund is a transaction. When a room
  closes, its history page opens with a link to each of them. Not earlier: it would tell who carries what.
- **Nobody needs to know it is a blockchain.** The wallet is a smart account that opens with a
  passkey, and fees are sponsored. The key stays on the player's device, or in their Varial wallet.

The stake can be any Stellar token. It is chosen when the contract is deployed.

### Built with

| | Used for |
|---|---|
| [Soroban](https://developers.stellar.org/docs/build/smart-contracts) | the escrow contract that holds every stake |
| [Smart Account Kit](https://github.com/stellar/smart-account-kit) | the wallet that opens with a passkey |
| [OpenZeppelin smart accounts](https://docs.openzeppelin.com/stellar-contracts/accounts/smart-account) | the contract behind that wallet |
| [OpenZeppelin Relayer with Channels](https://docs.openzeppelin.com/relayer/plugins/channels) | sends a player's stake and pays its network fee |
| [Varial](https://varialwallet.com) | the way in for players who have a wallet already |

### On the test network

Contract: [`CD2DP6QYYPBMUXWR4PG7U3432HZYXPTVFWGWD7VNQNIMTNG5L4UI4EWE`](https://stellar.expert/explorer/testnet/contract/CD2DP6QYYPBMUXWR4PG7U3432HZYXPTVFWGWD7VNQNIMTNG5L4UI4EWE)

One transaction of each kind, from our test matches:

| | What moved |
|---|---|
| [Stake](https://stellar.expert/explorer/testnet/tx/e45bc35860ace8d326e7de80086c1cf6c82de14eed3a0da24cab083dc9712f2e) | 10 XLM go from a player to the contract |
| [Kill](https://stellar.expert/explorer/testnet/tx/9427b7e9f913df21823b0e1e2ecd68dedab1e0173a0b4ed9c5549cfacd50fc56) | the victim's balance moves to the killer |
| [Death by monster](https://stellar.expert/explorer/testnet/tx/ed1d58dce8b2b36a837893629d4bf1237c336c5e8a30738cd33aed8a7db588c4) | the balance lies on the ground |
| [Pick-up](https://stellar.expert/explorer/testnet/tx/c20e8064db28d7fae8962f36d6d4184af5065bc8a1fa7861c282b130011289dd) | a dropped balance moves to the finder |
| [Exit](https://stellar.expert/explorer/testnet/tx/96b2b7a83d612426644f338896bd103017eabb8472290b02f662e0c69256298b) | 19 XLM to the winner's wallet, 1 XLM fee |
| [Nobody took it](https://stellar.expert/explorer/testnet/tx/2d7ed7eeb115d78511dac1c59fc67153800fbc5b4c87d64d220d7cad2cedc150) | the room closed, 9.5 of 10 dropped XLM go back |
| [Refund](https://stellar.expert/explorer/testnet/tx/036bcd6474e6028905e96f064ff931888dadd5c60135296fa3012f6962cfc2e9) | a cancelled wait, 10 XLM back |
| [Wallet refused](https://stellar.expert/explorer/testnet/tx/5c79e13b59bfd256c4dfb311fcd9fe027c0232c5a858859429a1243102636e3e) | the refund stays in the contract, for that wallet alone |
| [Taken back without the server](https://stellar.expert/explorer/testnet/tx/7fec36b59c9e5b527b503f07f95cb1685e381adfe006b87aa4b6125d6fef3f76) | after ten silent minutes, 10 XLM back |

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
