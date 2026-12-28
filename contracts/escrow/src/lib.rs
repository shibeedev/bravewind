#![no_std]
//! Escrow for the arena.
//!
//! The contract holds all stakes and does four things: take a stake, move money between the
//! characters of a room (a kill, or picking up loose money), pay a player who leaves through an
//! exit, and give money back when a wait is cancelled or something goes wrong.
//!
//! The match server (`operator`) reports who killed whom. It can never send money anywhere but to
//! the wallets that staked in the same room, plus the announced fee on an extraction. When it stays
//! silent for too long, everybody can take back their last recorded balance without it.

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error, token,
    Address, Env, Vec,
};

mod test;

/// Players that can be alive in one room at the same time.
pub const ROOM_SIZE: u32 = 10;
const BPS: i128 = 10_000;
const DAY_IN_LEDGERS: u32 = 17_280;
const KEEP: u32 = 30 * DAY_IN_LEDGERS;
const RENEW_BELOW: u32 = 15 * DAY_IN_LEDGERS;

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Config {
    /// The match server's account.
    pub operator: Address,
    /// The token everybody stakes. Chosen at deployment.
    pub token: Address,
    /// Receives the fee of an extraction.
    pub fee_to: Address,
    /// What every character stakes.
    pub stake: i128,
    /// Fee on an extraction, in hundredths of a percent.
    pub fee_bps: u32,
    /// Seconds without a sign of life from the operator before `reclaim` opens.
    pub silence: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Room {
    pub started: bool,
    pub alive: u32,
    /// Everything the characters of this room hold, loose money included.
    pub held: i128,
    /// Ledger time of the operator's last sign of life.
    pub last_seen: u64,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Status {
    Alive,
    /// Dead, and the money lies on the ground of the room.
    Loose,
    /// Dead or gone, holds nothing.
    Closed,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Character {
    pub room: u64,
    pub owner: Address,
    pub balance: i128,
    pub status: Status,
}

/// One entry of the match server's report.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Op {
    /// Room: the match begins, waiting is over.
    Start(u64),
    /// Room: the operator is still there.
    Beat(u64),
    /// Killer, victim: the victim's money goes to the killer.
    Kill(u64, u64),
    /// Character: died without a killer, the money lies on the ground.
    Fall(u64),
    /// From, to: loose money is picked up.
    Pick(u64, u64),
    /// Character: leaves through an exit and is paid, minus the fee.
    Extract(u64),
    /// Character: gets the whole balance back, no fee.
    Refund(u64),
}

#[contracttype]
enum Key {
    Config,
    Room(u64),
    Character(u64),
    /// Room, wallet: the wallet's latest character there.
    Seat(u64, Address),
}

#[contracterror]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    BadConfig = 1,
    CharacterExists = 2,
    AlreadyInRoom = 3,
    RoomFull = 4,
    UnknownRoom = 5,
    UnknownCharacter = 6,
    NotAlive = 7,
    NotLoose = 8,
    OtherRoom = 9,
    SameCharacter = 10,
    NothingHeld = 11,
    OperatorActive = 12,
    NotStarted = 13,
}

#[contractevent(topics = ["stake"])]
pub struct Staked {
    #[topic]
    pub room: u64,
    pub character: u64,
    pub amount: i128,
}

#[contractevent(topics = ["kill"])]
pub struct Killed {
    #[topic]
    pub room: u64,
    pub killer: u64,
    pub victim: u64,
    pub amount: i128,
}

#[contractevent(topics = ["fall"])]
pub struct Fell {
    #[topic]
    pub room: u64,
    pub character: u64,
    pub amount: i128,
}

#[contractevent(topics = ["pick"])]
pub struct Picked {
    #[topic]
    pub room: u64,
    pub from: u64,
    pub to: u64,
    pub amount: i128,
}

#[contractevent(topics = ["extract"])]
pub struct Extracted {
    #[topic]
    pub room: u64,
    pub character: u64,
    pub paid: i128,
    pub fee: i128,
}

#[contractevent(topics = ["refund"])]
pub struct Refunded {
    #[topic]
    pub room: u64,
    pub character: u64,
    pub amount: i128,
}

#[contract]
pub struct Escrow;

#[contractimpl]
impl Escrow {
    pub fn __constructor(env: Env, config: Config) {
        if config.stake <= 0 || config.fee_bps as i128 >= BPS || config.silence == 0 {
            panic_with_error!(&env, Error::BadConfig);
        }
        env.storage().instance().set(&Key::Config, &config);
    }

    /// A player puts the stake into a room as a new character. The only call a wallet ever signs.
    pub fn stake(env: Env, player: Address, room: u64, character: u64) {
        player.require_auth();
        let config = config(&env);
        if env.storage().persistent().has(&Key::Character(character)) {
            panic_with_error!(&env, Error::CharacterExists);
        }
        let seat = Key::Seat(room, player.clone());
        if let Some(earlier) = env.storage().persistent().get::<_, u64>(&seat) {
            if load(&env, earlier).status == Status::Alive {
                panic_with_error!(&env, Error::AlreadyInRoom);
            }
        }
        let mut state = find_room(&env, room).unwrap_or(Room {
            started: false,
            alive: 0,
            held: 0,
            last_seen: env.ledger().timestamp(),
        });
        if state.alive >= ROOM_SIZE {
            panic_with_error!(&env, Error::RoomFull);
        }
        state.alive += 1;
        state.held += config.stake;
        put(&env, &Key::Room(room), &state);
        put(&env, &seat, &character);
        let entry = Character {
            room,
            owner: player.clone(),
            balance: config.stake,
            status: Status::Alive,
        };
        put(&env, &Key::Character(character), &entry);
        token::Client::new(&env, &config.token).transfer(
            &player,
            env.current_contract_address(),
            &config.stake,
        );
        Staked {
            room,
            character,
            amount: config.stake,
        }
        .publish(&env);
    }

    /// The operator's report, applied in order. One bad entry rejects the whole report.
    pub fn settle(env: Env, ops: Vec<Op>) {
        config(&env).operator.require_auth();
        for op in ops.iter() {
            match op {
                Op::Start(room) => {
                    let mut state = room_of(&env, room);
                    state.started = true;
                    touch(&env, room, state);
                }
                Op::Beat(room) => touch(&env, room, room_of(&env, room)),
                Op::Kill(killer, victim) => kill(&env, killer, victim),
                Op::Fall(character) => fall(&env, character),
                Op::Pick(from, to) => pick(&env, from, to),
                Op::Extract(character) => extract(&env, character),
                Op::Refund(character) => {
                    let room = refund(&env, character);
                    touch(&env, room, room_of(&env, room));
                }
            }
        }
    }

    /// Gives a character's last recorded balance back to its wallet, without a fee, once the
    /// operator has been silent for too long. Anybody may call it: the money can only go to the
    /// wallet that staked, or, for loose money, to the wallet that dropped it.
    pub fn reclaim(env: Env, character: u64) {
        let state = room_of(&env, load(&env, character).room);
        if env.ledger().timestamp() <= state.last_seen + config(&env).silence {
            panic_with_error!(&env, Error::OperatorActive);
        }
        refund(&env, character);
    }

    pub fn config(env: Env) -> Config {
        config(&env)
    }

    pub fn room(env: Env, room: u64) -> Option<Room> {
        find_room(&env, room)
    }

    pub fn character(env: Env, character: u64) -> Option<Character> {
        env.storage().persistent().get(&Key::Character(character))
    }
}

fn kill(env: &Env, killer: u64, victim: u64) {
    if killer == victim {
        panic_with_error!(env, Error::SameCharacter);
    }
    let (mut winner, mut loser) = (alive(env, killer), alive(env, victim));
    let state = shared_room(env, &winner, &loser);
    let amount = loser.balance;
    winner.balance += amount;
    loser.balance = 0;
    loser.status = Status::Closed;
    save(env, killer, &winner);
    save(env, victim, &loser);
    touch(env, winner.room, leave(state));
    Killed {
        room: winner.room,
        killer,
        victim,
        amount,
    }
    .publish(env);
}

fn fall(env: &Env, character: u64) {
    let mut entry = alive(env, character);
    let state = playing(env, entry.room);
    entry.status = Status::Loose;
    save(env, character, &entry);
    touch(env, entry.room, leave(state));
    Fell {
        room: entry.room,
        character,
        amount: entry.balance,
    }
    .publish(env);
}

fn pick(env: &Env, from: u64, to: u64) {
    let (mut source, mut finder) = (load(env, from), alive(env, to));
    if source.status != Status::Loose {
        panic_with_error!(env, Error::NotLoose);
    }
    let state = shared_room(env, &source, &finder);
    let amount = source.balance;
    finder.balance += amount;
    source.balance = 0;
    source.status = Status::Closed;
    save(env, from, &source);
    save(env, to, &finder);
    touch(env, finder.room, state);
    Picked {
        room: finder.room,
        from,
        to,
        amount,
    }
    .publish(env);
}

fn extract(env: &Env, character: u64) {
    let mut entry = alive(env, character);
    let mut state = playing(env, entry.room);
    let config = config(env);
    let fee = entry.balance * config.fee_bps as i128 / BPS;
    let paid = entry.balance - fee;
    state.held -= entry.balance;
    entry.balance = 0;
    entry.status = Status::Closed;
    save(env, character, &entry);
    touch(env, entry.room, leave(state));
    pay(env, &config, &entry.owner, paid);
    pay(env, &config, &config.fee_to, fee);
    Extracted {
        room: entry.room,
        character,
        paid,
        fee,
    }
    .publish(env);
}

/// Returns the room, whose `last_seen` it leaves alone.
fn refund(env: &Env, character: u64) -> u64 {
    let mut entry = load(env, character);
    if entry.status == Status::Closed {
        panic_with_error!(env, Error::NothingHeld);
    }
    let mut state = room_of(env, entry.room);
    let amount = entry.balance;
    state.held -= amount;
    if entry.status == Status::Alive {
        state = leave(state);
    }
    entry.balance = 0;
    entry.status = Status::Closed;
    save(env, character, &entry);
    put(env, &Key::Room(entry.room), &state);
    pay(env, &config(env), &entry.owner, amount);
    Refunded {
        room: entry.room,
        character,
        amount,
    }
    .publish(env);
    entry.room
}

fn pay(env: &Env, config: &Config, to: &Address, amount: i128) {
    if amount > 0 {
        token::Client::new(env, &config.token).transfer(
            &env.current_contract_address(),
            to,
            &amount,
        );
    }
}

fn leave(mut state: Room) -> Room {
    state.alive -= 1;
    state
}

fn config(env: &Env) -> Config {
    env.storage().instance().extend_ttl(RENEW_BELOW, KEEP);
    env.storage().instance().get(&Key::Config).unwrap()
}

fn find_room(env: &Env, room: u64) -> Option<Room> {
    env.storage().persistent().get(&Key::Room(room))
}

fn room_of(env: &Env, room: u64) -> Room {
    find_room(env, room).unwrap_or_else(|| panic_with_error!(env, Error::UnknownRoom))
}

fn playing(env: &Env, room: u64) -> Room {
    let state = room_of(env, room);
    if !state.started {
        panic_with_error!(env, Error::NotStarted);
    }
    state
}

fn shared_room(env: &Env, a: &Character, b: &Character) -> Room {
    if a.room != b.room {
        panic_with_error!(env, Error::OtherRoom);
    }
    playing(env, a.room)
}

fn load(env: &Env, character: u64) -> Character {
    env.storage()
        .persistent()
        .get(&Key::Character(character))
        .unwrap_or_else(|| panic_with_error!(env, Error::UnknownCharacter))
}

fn alive(env: &Env, character: u64) -> Character {
    let entry = load(env, character);
    if entry.status != Status::Alive {
        panic_with_error!(env, Error::NotAlive);
    }
    entry
}

fn save(env: &Env, character: u64, entry: &Character) {
    put(env, &Key::Character(character), entry);
}

/// Stores the room with the operator's sign of life.
fn touch(env: &Env, room: u64, mut state: Room) {
    state.last_seen = env.ledger().timestamp();
    put(env, &Key::Room(room), &state);
}

fn put<T: soroban_sdk::IntoVal<Env, soroban_sdk::Val>>(env: &Env, key: &Key, value: &T) {
    let store = env.storage().persistent();
    store.set(key, value);
    store.extend_ttl(key, RENEW_BELOW, KEEP);
}
