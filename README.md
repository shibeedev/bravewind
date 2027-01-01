# Bravewind

![Bravewind. Stake. Join the battlefield. Fight your way out.](media/banner.jpg)

## 1. Introduction

Bravewind is a real-time PvP extraction game in the browser. Up to 10 players stake the same
amount of XLM and enter the same battlefield. Slay monsters, loot weapons and level up to grow stronger.
Kill a player and you take all the money (XLM) they have collected. Escape the battlefield alive, and
the money you have collected is yours.

The game runs on the Stellar **test network**, with test XLM.

### Demo material

- **Game:** [bravewind.xyz](https://bravewind.xyz)
- **Source code:** [github.com/shibeedev/bravewind](https://github.com/shibeedev/bravewind)
- **Contract:** [`CDKCDHZECWBBP4TO5M7IKQTJZGAADN6RDO3HJPH3VM2YPFQ4Q7DGBKPJ`](https://stellar.expert/explorer/testnet/contract/CDKCDHZECWBBP4TO5M7IKQTJZGAADN6RDO3HJPH3VM2YPFQ4Q7DGBKPJ)

Gameplay on [bravewind.xyz](https://bravewind.xyz):

| Choose a class and stake | Slay monsters and level up |
|---|---|
| ![The lobby with the four classes and the button that stakes 10 XLM](media/stake.jpg) | ![A mage levels up in the middle of a group of monsters](media/monsters.jpg) |
| **Kill players and take their XLM** | **Escape and keep the money** |
| ![A player has just taken the XLM of another one](media/kill.jpg) | ![A fighter stands in the open exit while the countdown runs](media/escape.jpg) |

## 2. Overall

### Core idea

Bravewind puts an RPG into a PvP extraction match:

- **Stake to join the battlefield:** every player brings the same stake and starts at level 1. A room
  holds up to 10 players, and new players can still join while the match runs.
- **Grow:** slay monsters to level up, and find the weapons, armor and skills for your own build.
- **Kill and loot:** a player you kill loses everything. You take their money ($XLM) and their gear.
- **Escape:** get out through the open exit alive, and the money you have collected is yours.
- **Balance:** the longer you stay, the more power and money you collect, but the risk is higher too:
  when you die, you lose everything. The richest player is marked on everybody's map, with their level.
  Newcomers can keep away, or try to kill them and take all the money they have collected.

### USP

- **PvP extraction meets RPG:** fight other players, loot their stakes and get out alive, with a fighter
  that grows like in an RPG. One death takes it all.
- **Motivation and retention:** players have two reasons to come back, gameplay depth and a financial
  stake. Every class can combine any of 18 skills, 6 ultimates and 16 pieces of gear, so players create
  their own builds and meta, and there is always another one to try. And every match is played for XLM.
- **Fast matching:** a match needs only 2 players to start, and new players keep joining while it runs.
- **Balanced risk and reward:** every kill makes you richer, and a bigger prize for the others. Only the
  richest player is shown to everybody, with their level, so newcomers know whom to avoid or to hunt.
- **No pop-ups during the fight:** the player confirms once, for the stake, before the match begins. After
  that no wallet window breaks the game. Thanks to the integrated OpenZeppelin Relayer, the stake costs
  the player no network fee either.
- **Ensured by a Stellar smart contract:** the contract manages all the funds, in the open. A stake goes
  straight from the player to the contract, and the operator cannot take it: there is no function for
  that, and only wallets that staked in the same room are paid, plus the 5% platform fee. Every stake,
  kill, death by monster, pick-up, payout and refund is recorded with the room, the fighters and the
  amount, and anybody can check it on-chain.

### Target customer

- **Players who like PvP with something to lose:** a fight means more when both sides carry their
  stake.
- **Players of PvP extraction games and RPGs, without knowing crypto:** they never have to learn what
  a wallet or a seed phrase is.

## 3. Game design

### How to play

1. **Choose a class:** Warrior, Archer, Mage or Assassin. Each has its own weapon, passive and skill,
   and starts at level 1.
2. **Stake 10 XLM:** everybody pays the same. Your fighter enters the battlefield and carries that money.
3. **Slay monsters and the boss to get gear and level up:** monsters give XP and drop gear and skills, and
   the boss always drops an ultimate. Each level adds 5% health and damage, up to level 10. Skills can be
   upgraded during the match: find the same one again. Chests in the houses hold weapons, skills and
   healing potions.
4. **Kill players and collect their staked XLM and gear:** you get all the money the victim has collected.
   Their gear drops as a chest that anybody can open. If a monster kills a player, the money falls to the
   ground, and whoever finds it keeps it.
5. **Escape to keep all the money you have collected:** the battlefield has 3 exit gates. One of them is
   open, and it changes every 3 minutes. Stand in it for 10 seconds without being hit and your money is
   paid to your wallet, less the 5% platform fee. Everybody is told that somebody is leaving, but not
   who or where.

### Matching and balance

- **Fast matching:** a match starts as soon as 2 players are in. New players can join it at any time,
  up to 10 in one room.
- **A safe start for newcomers:** for the first 3 minutes nobody can hurt you, unless you attack another
  player first. For the first 5 minutes you gain 50% more XP, to catch up with those who came earlier.
- **Nobody starts stronger:** everybody stakes the same and starts at level 1. No gear, skill or level
  is kept for the next match.
- **The richest player, most likely the strongest, is shown to everybody:** as soon as one player carries
  more than the others, everybody sees them on the map, together with their level. Keep away, or go for
  the biggest prize.
- **All others stay hidden:** only players near them see them, and nobody sees their money or level. You
  can only guess from the gear they wear. Houses and tall grass hide you, but attacking or being hit
  gives you away for 1.5 seconds.
- **Risk grows with reward:** every kill adds to the money you carry, and dying costs all of it,
  together with your gear, skills and levels.
- **Only escaping through the gate keeps your money:** closing the page does not. The fighter stays where
  it is and can be hit, and after 2 minutes away it counts as dead. Whoever is still alive 90 minutes
  after the stake is paid out as well.

### Gameplay depth for retention: many classes, skills and combinations

You find your build on the way, so every match asks for new choices. There is always another
combination to try and a new meta to beat, and that is the reason to play again.

- **4 classes:** the Warrior heals with basic attacks, the Archer hits harder from afar, the Mage
  shortens cooldowns by casting, and the Assassin hits harder from behind.
- **18 skills and 6 ultimates:** carry 2 skills, and 1 ultimate from level 6. Any class can use any of
  them. That makes 3,672 combinations of class, skills and ultimate, before any gear.
- **Choices that last:** a skill you take stays until the match is over for you. Find the same one again
  to upgrade it. The last upgrade adds a new effect.
- **16 pieces of gear:** 7 weapons, 4 armors and 5 charms, one of each at a time. They change how you
  fight and how you look, so others can read your strength.
- **7 stats:** physical and magic damage, armor, magic resistance, two kinds of piercing, and attack
  speed. Armor reduces physical damage, magic resistance reduces magic, and piercing ignores a part of
  either.
- **Skills and gear work together:** pull a group into one spot with Gravity Well and throw a Fire Bomb
  on it, or speed up a slow Warhammer with Frenzy Charm and War Cry.

### Smart contract

The [contract](contracts/escrow/src/lib.rs) holds all the money of the game and keeps a balance for every
fighter. This is how it works in a match:

1. **The player stakes:** the match server promises a place in a room and signs it. The player's wallet
   then signs one permission, to stake 10 XLM for this very place. The contract checks both signatures,
   takes the stake and opens the balance of the fighter.
2. **OpenZeppelin pays the network fee:** the player signs only that permission, not a whole transaction.
   The match server checks that it belongs to a promised place and passes it to the OpenZeppelin Relayer.
   There, one of many channel accounts puts it into a transaction, so many players can stake at the same
   time, and a fund account pays the network fee. In our [sample stake](https://stellar.expert/explorer/testnet/tx/7f8f78eee47710730f74e4bb38922f2da6cdfd15577d268c6c09c5b6ac4af09b)
   that was 0.14 XLM, and the player paid none of it. New passkey wallets are created the same way.
3. **The server reports, the contract moves the money:** when a player is killed, the balance goes to the
   killer. When a monster kills the player, the balance lies on the ground until somebody picks it up. The
   server signs these reports with its own account and pays their network fee, so the player is never
   asked for anything during the match.
4. **The contract pays:** whoever escapes gets the whole balance in the wallet that staked, less the 5%
   platform fee. Whoever cancels the wait for a second player gets the full stake back.
5. **Recorded on-chain:** each of these steps leaves an entry on Stellar with the room, the fighters
   and the amount.

**Why the operator cannot take the stakes:** a report names only rooms and fighters, never a wallet or an
amount. The contract looks up both by itself: the wallet that staked, and the balance in its own records. It
refuses to move money between rooms, and the platform fee and its receiver were fixed when it was
deployed.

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
    G -->|"Nobody finds it"| I["Back to its owner, less 5% platform fee"]
    D -->|"Leaves through the open exit"| P["Paid to the wallet, less 5% platform fee"]
    D -->|"90 minutes are over"| P
```

- **Platform fees:** 5% of every payout. A cancelled wait and a refund after a failure cost nothing.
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
    Note over C: Holds the stake and keeps a balance for every fighter
    loop During the match
        B->>S: Key presses and aim
        S->>B: What this player is allowed to see
        S->>C: Killed by a player: the balance goes to the killer
        S->>C: Killed by a monster: the balance lies on the ground
        S->>C: Picked up: the balance goes to the finder
    end
    Note over C: Pays only wallets that staked in this room, plus the 5% platform fee
    alt Escaped, or 90 minutes are over
        S->>C: The fighter has left
        C->>B: Balance to the wallet, less the platform fee
    else Nobody picked the money up
        S->>C: The room closes
        C->>B: Back to the wallet that lost it, less the platform fee
    else The wait for a second player is cancelled
        S->>C: Refund
        C->>B: The whole stake, no fee
    else The server is silent for 10 minutes
        B->>C: The player takes the money back alone
        C->>B: The last recorded balance, no fee
    end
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
4. **Settlement:** every time money changes hands, by a kill, a fall or a pick-up, the contract is told in
   the order it happened. The match does not wait for it, but a payout does: it is sent only after
   everything before it is on record.
5. **Without the server:** after 10 minutes of silence everybody can take back their last recorded
   balance. Two hours after a stake this is possible even if the server keeps reporting.

### Contract and sample transactions

Contract: [`CDKCDHZECWBBP4TO5M7IKQTJZGAADN6RDO3HJPH3VM2YPFQ4Q7DGBKPJ`](https://stellar.expert/explorer/testnet/contract/CDKCDHZECWBBP4TO5M7IKQTJZGAADN6RDO3HJPH3VM2YPFQ4Q7DGBKPJ)

| Transaction | What moved |
|---|---|
| [Stake](https://stellar.expert/explorer/testnet/tx/7f8f78eee47710730f74e4bb38922f2da6cdfd15577d268c6c09c5b6ac4af09b) | 10 XLM go from a player to the contract |
| [Kill](https://stellar.expert/explorer/testnet/tx/1632db65ad81c88909c9d9a741390c552e32cde21552778152091fc67787b5aa) | The victim's balance moves to the killer |
| [Death by monster](https://stellar.expert/explorer/testnet/tx/be8d88591bf541bd4cf41b0eb900c6688548ac51a177f34bb187f4b444deb812) | The balance lies on the ground |
| [Pick-up](https://stellar.expert/explorer/testnet/tx/f4c4ae5acaf2f0d13cf73ca946d97787287ec0d8a1303b64d126e840a4954ec1) | A dropped balance moves to the finder |
| [Exit](https://stellar.expert/explorer/testnet/tx/2747a9ed9c31fbfd389d652b8a12bbdaf00a0560c547437c4a8f5d1d339c7362) | 19 XLM to the winner's wallet, 1 XLM platform fee |
| [Nobody took it](https://stellar.expert/explorer/testnet/tx/d1936d3ab535a0923174baf057cd32f011f0c730cb1c9feb54a389dcc42f76a0) | The room closed, 19 of 20 dropped XLM go back |
| [Refund](https://stellar.expert/explorer/testnet/tx/1fda7f79ba824511786448d52d5cf7b983170485ca2e21296a34fcca20bf1c73) | A cancelled wait, 10 XLM back |
| [Wallet refused](https://stellar.expert/explorer/testnet/tx/16ba04af91389ccd4318e2450e6cf936991312c94f606de0995d8036c309b215) | The refund stays in the contract, for that wallet alone |
| [Taken back without the server](https://stellar.expert/explorer/testnet/tx/427dd0d3bf4689187824ccdd4f02b5063480fbf9f7e59db23a9ad9d890e18fdb) | After ten silent minutes, 10 XLM back |

Your own matches can be checked the same way. The game at [bravewind.xyz](https://bravewind.xyz) runs on
[its own copy](https://stellar.expert/explorer/testnet/contract/CAM3CM5CUMGW77EYMQE6OLC2FJGEZCHXSLYW5OWG2TQIKZPJUOTA6QOK)
of the same contract. A game you start yourself deploys one too and prints its address. When a room
closes, its history page links to every transaction of that match.

### Tech stack

| Part | Built with |
|---|---|
| Contract | Rust, Soroban SDK |
| Wallets | [Smart Account Kit](https://github.com/stellar/smart-account-kit) with [OpenZeppelin smart accounts](https://docs.openzeppelin.com/stellar-contracts/accounts/smart-account) for passkeys, [Varial](https://varialwallet.com) SDK |
| Network fees | [OpenZeppelin Relayer with Channels](https://docs.openzeppelin.com/relayer/plugins/channels) |
| Match server | Node.js, TypeScript, Colyseus, Express, SQLite, Stellar SDK |
| Game | TypeScript, PlayCanvas on WebGPU with a WebGL 2 fallback, Vite |

## 5. Contribution to Stellar

- **Every match makes XLM circulate:** XLM is the only currency of the game. Players bring it to a match,
  take it from each other and carry it home to their wallets. Stakes, kills, pick-ups and payouts all
  settle on Stellar.
- **A new PvP extraction game on Stellar, with an in-depth RPG:** classes, builds and levels give players
  a reason to stay. The game also brings new people to Stellar: a fingerprint or face unlock makes a smart
  account, with no seed phrase and no network fee. They come for the game and leave with a Stellar wallet.
- **An escrow that other PvP games can use:** the contract knows rooms, fighters and balances, but
  nothing of our classes or monsters. The token, the stake and the platform fee are set when it is
  deployed.
- **Strangers can play each other for money:** the contract holds the stakes and pays the players, and
  anybody can check it on-chain.

## 6. How to run

### Play the demo at

<https://bravewind.xyz>, in a current desktop browser.

### Set up on local

You need [Node.js](https://nodejs.org) 24 or newer and a current Chrome. Download the code from
[github.com/shibeedev/bravewind](https://github.com/shibeedev/bravewind), with **Code → Download ZIP** or with Git:

```bash
git clone https://github.com/shibeedev/bravewind.git
cd bravewind
npm install
npm start
```

Open <http://localhost:8080>. The first start takes about half a minute longer: it creates test
accounts, funds them and deploys the contract. There are no keys or accounts to set up, and one button
in the game gives you test money.

**To test PvP locally,** open <http://localhost:8080/?player=2> in a second window. It has its own wallet
and its own fighter, so you can play both sides. New fighters cannot be hurt for their first 3 minutes.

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

1. **Deeper gameplay:** more maps, classes, skills and weapons.
2. **Regular balance updates:** tune classes, skills and gear regularly, based on real matches, to keep the
   meta fair and fresh.
3. **Audit and mainnet launch:** an independent audit of the smart contract, then the launch on the Stellar
   main network.
4. **An open-world RPG mode:** our most ambitious goal. A big open world with questlines, side by side with
   the match mode of today.
