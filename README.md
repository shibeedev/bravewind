# Bravewind

## 1. Introduction

### Short introduction

Bravewind is a real-time PvP extraction game in the browser. Up to 10 players stake 10 XLM each and
enter the same village. Kill a player and you take all the money they carry. Leave through the one
open exit and the money is paid to your Stellar wallet.

The game runs on the Stellar **test network**, with test XLM.

### Demo material

- **Game:** [run it on your computer](#6-how-to-run) with two commands
- **Source code:** this repository
- **Contract:** [`CDKCDHZECWBBP4TO5M7IKQTJZGAADN6RDO3HJPH3VM2YPFQ4Q7DGBKPJ`](https://stellar.expert/explorer/testnet/contract/CDKCDHZECWBBP4TO5M7IKQTJZGAADN6RDO3HJPH3VM2YPFQ4Q7DGBKPJ)
- **Transactions:** [one of every kind](#contract-and-sample-transactions), from our test matches

## 2. Overall

### Core idea

Every player brings the same stake and carries it through the match. Monsters make you stronger,
players make you richer, and only the exit makes the money yours. The longer you stay, the more you
can win and the more you can lose.

A contract on Stellar holds all the money. Every stake, kill, pick-up and payout is recorded
in a transaction that anybody can look up.

### USP

- **Every kill moves money on Stellar:** the contract moves the victim's balance to the killer while
  the match goes on, not in one sum at the end.
- **Every stranger is a gamble:** only the richest player is shown. Of all others you see neither money
  nor level, and can only guess from the gear they wear.
- **The smart contract ensures the operator cannot take the stakes:** it has no function to withdraw
  them. It pays only wallets that staked in the same room, plus an announced 5% fee. Players can even
  take their money back without our server.
- **No matchmaking:** a match starts with 2 players, and others can join it at any time while there
  is room.

### Target customer

- **Players who like PvP with something to lose:** a fight means more when both sides carry their
  stake.
- **Players who are new to crypto:** a fingerprint or face unlock makes the wallet. There is no seed
  phrase to write down and no network fee to pay.
- **Players who already have a Stellar wallet:** they enter with Varial and are paid to the same
  account.

## 3. Gameplay

### Everybody enters with the same stake

Choose a class and stake 10 XLM to create a fighter. For the first 3 minutes nobody can hurt you,
unless you attack another player first. For the first 5 minutes you also gain 50% more XP, which helps
those who join a running match.

### Kill a player and take all their money

- **Killed by a player:** the killer gets everything the victim carried, at once.
- **Killed by a monster:** the money falls to the ground, and whoever finds it keeps it.
- **Gear:** it drops as a chest that anybody can open. Levels and skills are lost.
- **Leaving the page does not save you:** the fighter stays where it is and can be hit. Come back
  within 2 minutes and you play on. After that it counts as dead.

### Only the open exit makes the money yours

The map has 3 exits. One of them is open, and it changes every 3 minutes. Stand in it for 10 seconds
without being hit and your money is paid to your wallet, less the 5% fee. Everybody is told that
somebody is leaving, but not who or where.

### The richest player is shown to everybody

As soon as one player carries more than the others, everybody sees them on the map, together with their
level. Winning a fight makes you the next target. All others are seen only by players near them, and
can hide even from those:

- **Houses:** all of them can be entered. Nobody outside sees who is in there.
- **Tall grass:** it hides you from players and monsters.
- **Attacking or being hit** gives you away for 1.5 seconds.

### Build a new fighter in every match

You start at level 1 with the weapon and the skill of your class, and find everything else on the way.
No gear, skill or level is kept for the next match, so nobody enters stronger than the others.

- **4 classes:** Warrior, Archer, Mage and Assassin, each with its own passive and its own skill.
- **18 skills and 6 ultimates:** carry 2 skills, and 1 ultimate from level 6. Any class can use any of
  them. Find the same one again to upgrade it.
- **16 pieces of gear:** 7 weapons, 4 armors and 5 charms, one of each at a time. They change how you
  look, so others can read your strength.
- **7 stats:** physical and magic damage, armor, magic resistance, two kinds of piercing, and attack
  speed.
- **Your own look:** name, hair, eyes and outfit stay with you, and none of them makes you stronger.

### Fight monsters to grow

Zombies, Elite Zombies, Bloaters and Feral Hounds give XP up to level 10 and drop gear and skills.
The boss, the Bloater King, always drops one ultimate and one piece of gear. Chests in the houses hold
weapons, skills and healing potions. Monsters never drop money: all the money in a match was staked.

## 4. How it works

### Business flow

```mermaid
flowchart TD
    A["Player stakes 10 XLM"] --> B["Contract holds the money"]
    B --> C{"Has a second player come?"}
    C -->|"No, the player cancels"| R["Full refund, no fee"]
    C -->|Yes| D["The match"]
    D -->|"Kills a player"| E["Gets everything the victim carried"]
    E --> D
    D -->|"Killed by a player"| F["Everything goes to the killer"]
    D -->|"Killed by a monster, or offline for 2 minutes"| G["Money lies on the ground"]
    G -->|"Somebody finds it"| H["Goes to the finder"]
    G -->|"Nobody finds it"| I["Back to its owner, less 5%"]
    D -->|"Leaves through the open exit"| P["Paid to the wallet, less 5%"]
    D -->|"90 minutes are over"| P
```

- **Revenue:** 5% of every payout. A cancelled wait and a refund after a failure cost nothing.
- **Money on the ground:** if nobody finds it, its owner gets it back when the room closes, or 90
  minutes after the stake.

### Technical flow

```mermaid
sequenceDiagram
    participant B as Browser
    participant S as Match server
    participant R as OpenZeppelin Relayer
    participant C as Escrow contract
    B->>S: Asks for a place in a room
    S->>B: Place, signed by the server
    B->>B: Player signs the stake with passkey or Varial
    B->>S: Signed stake
    S->>R: Passes it on
    R->>C: Sends the stake and pays the network fee
    loop During the match
        B->>S: Key presses and aim
        S->>B: What this player is allowed to see
        S->>C: Kills and pick-ups, in order
    end
    S->>C: Player has left through the exit
    C->>B: Payout to the player's wallet
```

1. **Stake:** the player signs once, for the stake. The contract takes it only with the server's
   signature for that very place, so strangers cannot fill the rooms. If the relayer is away, the
   server pays the network fee itself.
2. **Fight:** the server computes every position and every hit, 30 times a second, and accepts nothing
   but key presses and aim. The browser runs the same movement code, so your own steps do not wait for
   the network.
3. **Hidden information:** the server sends each player only what that player may know. The money
   and level of others are not sent, nor the position of anybody out of sight. The one
   exception is the richest player, whose position and level everybody gets.
4. **Settlement:** kills and pick-ups go to the contract in the order they happened. The match does
   not wait for them, but a payout does: it is sent only after everything before it is on record.
5. **Without the server:** after 10 minutes of silence everybody can take back their last recorded
   balance. Two hours after a stake this is possible even if the server keeps reporting.

### Tech stack

| Part | Built with |
|---|---|
| Contract | Rust, Soroban SDK |
| Wallets | [Smart Account Kit](https://github.com/stellar/smart-account-kit) with [OpenZeppelin smart accounts](https://docs.openzeppelin.com/stellar-contracts/accounts/smart-account) for passkeys, [Varial](https://varialwallet.com) SDK |
| Network fees | [OpenZeppelin Relayer with Channels](https://docs.openzeppelin.com/relayer/plugins/channels) |
| Match server | Node.js, TypeScript, Colyseus, Express, SQLite, Stellar SDK |
| Game | TypeScript, PlayCanvas on WebGPU with a WebGL 2 fallback, Vite |

## 5. Contribution to Stellar

### What is new

- **An escrow for games in which players win each other's money:** the
  [contract](contracts/escrow/src/lib.rs) moves balances between players during a live match. It knows
  rooms, fighters and balances, but no classes or monsters. The token, the stake and the fee are set
  when it is deployed, so the same design fits other PvP games.
- **A smart contract that ensures the operator cannot take the stakes:** the server reports what
  happened in the match, and the contract decides where money can go. It pays only wallets that staked
  in that room, plus the fee. Two hours after a stake, its owner can take the balance back whatever the
  server does.
- **One wallet cannot stop the others:** a Stellar account can refuse a payment. Its share then waits
  in the contract for that wallet alone, and everybody else is paid as usual.
- **A Stellar game without the crypto hurdles:** a passkey makes a smart account, the network fees are
  paid for the player, and the stake is the only transaction to confirm.

### Contract and sample transactions

Contract: [`CDKCDHZECWBBP4TO5M7IKQTJZGAADN6RDO3HJPH3VM2YPFQ4Q7DGBKPJ`](https://stellar.expert/explorer/testnet/contract/CDKCDHZECWBBP4TO5M7IKQTJZGAADN6RDO3HJPH3VM2YPFQ4Q7DGBKPJ)

| Transaction | What moved |
|---|---|
| [Stake](https://stellar.expert/explorer/testnet/tx/7f8f78eee47710730f74e4bb38922f2da6cdfd15577d268c6c09c5b6ac4af09b) | 10 XLM go from a player to the contract |
| [Kill](https://stellar.expert/explorer/testnet/tx/1632db65ad81c88909c9d9a741390c552e32cde21552778152091fc67787b5aa) | The victim's balance moves to the killer |
| [Death by monster](https://stellar.expert/explorer/testnet/tx/be8d88591bf541bd4cf41b0eb900c6688548ac51a177f34bb187f4b444deb812) | The balance lies on the ground |
| [Pick-up](https://stellar.expert/explorer/testnet/tx/f4c4ae5acaf2f0d13cf73ca946d97787287ec0d8a1303b64d126e840a4954ec1) | A dropped balance moves to the finder |
| [Exit](https://stellar.expert/explorer/testnet/tx/2747a9ed9c31fbfd389d652b8a12bbdaf00a0560c547437c4a8f5d1d339c7362) | 19 XLM to the winner's wallet, 1 XLM fee |
| [Nobody took it](https://stellar.expert/explorer/testnet/tx/d1936d3ab535a0923174baf057cd32f011f0c730cb1c9feb54a389dcc42f76a0) | The room closed, 19 of 20 dropped XLM go back |
| [Refund](https://stellar.expert/explorer/testnet/tx/1fda7f79ba824511786448d52d5cf7b983170485ca2e21296a34fcca20bf1c73) | A cancelled wait, 10 XLM back |
| [Wallet refused](https://stellar.expert/explorer/testnet/tx/16ba04af91389ccd4318e2450e6cf936991312c94f606de0995d8036c309b215) | The refund stays in the contract, for that wallet alone |
| [Taken back without the server](https://stellar.expert/explorer/testnet/tx/427dd0d3bf4689187824ccdd4f02b5063480fbf9f7e59db23a9ad9d890e18fdb) | After ten silent minutes, 10 XLM back |

Your own matches can be checked the same way. The game you start deploys its own copy of the contract
and prints its address. When a room closes, its history page links to every transaction of that match.

## 6. How to run

### Play the demo at

<http://localhost:8080>, once the game runs on your computer.

### Set up on local

You need [Node.js](https://nodejs.org) 24 or newer and a current Chrome.

```bash
npm install
npm start
```

Open <http://localhost:8080>. The first start takes about half a minute longer: it creates test
accounts, funds them and deploys the contract. There are no keys or accounts to set up, and one button
in the game gives you test money.

**Playing alone:** a match needs two players. Open <http://localhost:8080/?player=2> in a second
window. It has its own wallet and its own fighter, so you can fight yourself.

**Controls:** the list is also in the settings of the game.

| Key | What it does |
|---|---|
| `W` `A` `S` `D` | Walk |
| Mouse, left button | Aim, attack |
| `Q` | Skill of your class |
| `E` `R` | Skills found on the way |
| `Space` | Ultimate |
| `F` | Pick up, open a chest |
| `C` | Drink a healing potion |
| `Tab` | Show your stats |
| Wheel | Zoom |
| `M` | Mute |

**Several computers in one network:** start the game with `npm start -- --lan` and open the address it
prints on the others. Varial works there right away. Browsers allow passkeys only on safe pages, so
for passkeys each of the others needs this once: open
`chrome://flags/#unsafely-treat-insecure-origin-as-secure`, enter that address, choose Enabled and
relaunch.

**Environment variables:** none is required.

| Variable | Default | What it is |
|---|---|---|
| `PORT` | `2567` | Port of the match server |
| `DATA_DIR` | `server/data` | Where the server keeps its keys and its journal |
| `RPC_URL` | `https://soroban-testnet.stellar.org` | Stellar RPC server |
| `OPERATOR_SECRET` | Created at the first start | Secret key of the account that reports the matches |
| `CONTRACT_ID` | Deployed at the first start | Contract to use instead of an own copy |
| `VITE_SERVER_URL` | Port 2567 of the same host | Address of the match server, read when the page is built |

## 7. What's next after the hackathon

- **A public server:** play from a link, without installing anything.
- **Balance from real matches:** tune classes, skills and monsters to how people play.
- **More maps:** the village is the first one.
- **Main network:** launch there after an independent audit of the contract.
