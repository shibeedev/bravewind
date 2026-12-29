#![cfg(test)]
extern crate std;

use super::*;
use ed25519_dalek::{Signer, SigningKey};
use soroban_sdk::{
    testutils::{Address as _, IssuerFlags, Ledger, MockAuth, MockAuthInvoke},
    token::{StellarAssetClient, TokenClient},
    vec, IntoVal,
};
use std::vec::Vec as List;

const STAKE: i128 = 100_000_000;
const SILENCE: u64 = 600;
const LONGEST: u64 = 7_200;
/// Seats of these tests never run out by themselves.
const UNTIL: u64 = u64::MAX;

fn gate() -> SigningKey {
    SigningKey::from_bytes(&[7; 32])
}

struct World<'a> {
    env: Env,
    escrow: EscrowClient<'a>,
    token: TokenClient<'a>,
    issuer: StellarAssetClient<'a>,
    fee_to: Address,
    operator: Address,
    players: List<Address>,
}

fn world<'a>(players: usize) -> World<'a> {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(1_000);
    let (operator, fee_to) = (Address::generate(&env), Address::generate(&env));
    let asset = env.register_stellar_asset_contract_v2(Address::generate(&env));
    asset.issuer().set_flag(IssuerFlags::RevocableFlag);
    let config = Config {
        operator: operator.clone(),
        gate: BytesN::from_array(&env, gate().verifying_key().as_bytes()),
        token: asset.address(),
        fee_to: fee_to.clone(),
        stake: STAKE,
        fee_bps: 500,
        silence: SILENCE,
        longest: LONGEST,
    };
    let escrow = EscrowClient::new(&env, &env.register(Escrow, (config,)));
    let mint = StellarAssetClient::new(&env, &asset.address());
    let players = (0..players)
        .map(|_| {
            let player = Address::generate(&env);
            mint.mint(&player, &(STAKE * 10));
            player
        })
        .collect();
    World {
        token: TokenClient::new(&env, &asset.address()),
        issuer: mint,
        env,
        escrow,
        fee_to,
        operator,
        players,
    }
}

impl World<'_> {
    /// Characters 1, 2, 3… in room 7, already playing.
    fn playing(players: usize) -> Self {
        let w = world(players);
        for (i, player) in w.players.iter().enumerate() {
            w.stake(player, 7, i as u64 + 1);
        }
        w.settle(&[Op::Start(7)]);
        w
    }
    /// What the match server signs for a place.
    fn seat(&self, player: &Address, room: u64, character: u64, until: u64) -> BytesN<64> {
        let place = (
            symbol_short!("seat"),
            self.escrow.address.clone(),
            player.clone(),
            room,
            character,
            until,
        );
        let bytes: List<u8> = place.to_xdr(&self.env).iter().collect();
        BytesN::from_array(&self.env, &gate().sign(&bytes).to_bytes())
    }
    fn stake(&self, player: &Address, room: u64, character: u64) {
        let seat = self.seat(player, room, character, UNTIL);
        self.escrow.stake(player, &room, &character, &UNTIL, &seat);
    }
    fn no_stake(&self, player: &Address, room: u64, character: u64, error: Error) {
        let seat = self.seat(player, room, character, UNTIL);
        let result = self
            .escrow
            .try_stake(player, &room, &character, &UNTIL, &seat);
        assert_eq!(result, Err(Ok(error.into())));
    }
    /// Makes a wallet refuse money, or take it again.
    fn accepts(&self, player: usize, yes: bool) {
        self.issuer.set_authorized(&self.players[player], &yes);
    }
    fn settle(&self, ops: &[Op]) {
        self.escrow.settle(&Vec::from_slice(&self.env, ops));
    }
    fn fails(&self, ops: &[Op], error: Error) {
        let result = self.escrow.try_settle(&Vec::from_slice(&self.env, ops));
        assert_eq!(result, Err(Ok(error.into())));
    }
    fn vault(&self) -> i128 {
        self.token.balance(&self.escrow.address)
    }
    fn wallet(&self, player: usize) -> i128 {
        self.token.balance(&self.players[player])
    }
    fn balance(&self, character: u64) -> i128 {
        self.escrow.character(&character).unwrap().balance
    }
}

#[test]
fn every_character_stakes_the_same_amount() {
    let w = World::playing(3);
    assert_eq!(w.vault(), STAKE * 3);
    for i in 0..3 {
        assert_eq!(w.wallet(i), STAKE * 9);
        assert_eq!(w.balance(i as u64 + 1), STAKE);
    }
    assert_eq!(w.escrow.room(&7).unwrap().held, STAKE * 3);
}

#[test]
fn a_kill_moves_everything_and_an_exit_pays_minus_five_percent() {
    let w = World::playing(3);
    w.settle(&[Op::Kill(1, 2), Op::Kill(1, 3)]);
    assert_eq!(w.balance(1), STAKE * 3);
    w.settle(&[Op::Extract(1)]);
    assert_eq!(w.wallet(0), STAKE * 9 + STAKE * 3 * 95 / 100);
    assert_eq!(w.token.balance(&w.fee_to), STAKE * 3 * 5 / 100);
    assert_eq!(w.vault(), 0);
    assert_eq!(w.escrow.room(&7).unwrap().alive, 0);
}

#[test]
fn loose_money_goes_to_whoever_picks_it_up() {
    let w = World::playing(3);
    w.settle(&[Op::Fall(2)]);
    assert_eq!(w.escrow.character(&2).unwrap().status, Status::Loose);
    w.settle(&[Op::Pick(2, 3)]);
    assert_eq!(w.balance(3), STAKE * 2);
    w.fails(&[Op::Pick(2, 1)], Error::NotLoose);
}

#[test]
fn loose_money_nobody_took_costs_the_same_fee_as_the_exit() {
    let w = World::playing(3);
    w.settle(&[Op::Kill(1, 2), Op::Kill(1, 3), Op::Fall(1)]);
    w.fails(&[Op::Extract(1)], Error::NotAlive);
    w.settle(&[Op::Return(1)]);
    assert_eq!(w.wallet(0), STAKE * 9 + STAKE * 3 * 95 / 100);
    assert_eq!(w.token.balance(&w.fee_to), STAKE * 3 * 5 / 100);
    assert_eq!(w.vault(), 0);
    let room = w.escrow.room(&7).unwrap();
    assert_eq!((room.alive, room.held), (0, 0));
    w.fails(&[Op::Return(1)], Error::NotLoose);
}

#[test]
fn only_loose_money_is_returned() {
    let w = World::playing(2);
    w.fails(&[Op::Return(1)], Error::NotLoose);
    w.settle(&[Op::Fall(2), Op::Pick(2, 1)]);
    w.fails(&[Op::Return(2)], Error::NotLoose);
    // When something goes wrong, loose money too comes back in full.
    w.settle(&[Op::Fall(1), Op::Refund(1)]);
    assert_eq!(w.wallet(0), STAKE * 11);
}

#[test]
fn cancelling_the_wait_returns_the_whole_stake() {
    let w = world(1);
    w.stake(&w.players[0], 7, 1);
    w.settle(&[Op::Refund(1)]);
    assert_eq!(w.wallet(0), STAKE * 10);
    assert_eq!(w.token.balance(&w.fee_to), 0);
}

#[test]
fn nobody_wins_or_leaves_before_the_match_starts() {
    let w = world(2);
    w.stake(&w.players[0], 7, 1);
    w.stake(&w.players[1], 7, 2);
    w.fails(&[Op::Kill(1, 2)], Error::NotStarted);
    w.fails(&[Op::Fall(1)], Error::NotStarted);
    w.fails(&[Op::Extract(1)], Error::NotStarted);
}

#[test]
fn a_room_never_holds_more_than_ten() {
    let w = world(11);
    for i in 0..10 {
        w.stake(&w.players[i], 7, i as u64 + 1);
    }
    w.no_stake(&w.players[10], 7, 11, Error::RoomFull);
    w.settle(&[Op::Start(7), Op::Kill(1, 2)]);
    w.stake(&w.players[10], 7, 11);
}

#[test]
fn one_wallet_has_one_character_in_a_room() {
    let w = World::playing(2);
    w.no_stake(&w.players[0], 7, 9, Error::AlreadyInRoom);
    w.stake(&w.players[0], 8, 9);
    w.settle(&[Op::Kill(2, 1)]);
    w.stake(&w.players[0], 7, 10);
}

#[test]
fn a_character_code_is_used_once() {
    let w = World::playing(2);
    w.no_stake(&w.players[0], 8, 2, Error::CharacterExists);
}

#[test]
fn money_never_crosses_rooms() {
    let w = world(2);
    w.stake(&w.players[0], 7, 1);
    w.stake(&w.players[1], 8, 2);
    w.settle(&[Op::Start(7), Op::Start(8)]);
    w.fails(&[Op::Kill(1, 2)], Error::OtherRoom);
    w.settle(&[Op::Fall(2)]);
    w.fails(&[Op::Pick(2, 1)], Error::OtherRoom);
}

#[test]
fn the_same_report_cannot_pay_twice() {
    let w = World::playing(3);
    w.settle(&[Op::Kill(1, 2), Op::Extract(1)]);
    w.fails(&[Op::Extract(1)], Error::NotAlive);
    w.fails(&[Op::Kill(3, 2)], Error::NotAlive);
    w.fails(&[Op::Refund(1)], Error::NothingHeld);
    w.fails(&[Op::Kill(3, 3)], Error::SameCharacter);
    assert_eq!(w.vault(), STAKE);
}

#[test]
fn one_bad_entry_rejects_the_whole_report() {
    let w = World::playing(2);
    w.fails(&[Op::Kill(1, 2), Op::Extract(9)], Error::UnknownCharacter);
    assert_eq!(w.balance(2), STAKE);
}

#[test]
fn money_comes_back_after_ten_silent_minutes() {
    let w = World::playing(3);
    w.settle(&[Op::Kill(1, 2), Op::Fall(3)]);
    w.env.ledger().set_timestamp(1_000 + SILENCE);
    let early = w.escrow.try_reclaim(&1);
    assert_eq!(early, Err(Ok(Error::OperatorActive.into())));
    w.env.ledger().set_timestamp(1_001 + SILENCE);
    w.escrow.reclaim(&1);
    // The first one out must not restart the clock for the others.
    w.escrow.reclaim(&3);
    assert_eq!(w.wallet(0), STAKE * 11);
    assert_eq!(w.wallet(2), STAKE * 10);
    assert_eq!(w.vault(), 0);
    assert!(w.escrow.try_reclaim(&2).is_err());
}

#[test]
fn a_sign_of_life_keeps_reclaim_closed() {
    let w = World::playing(2);
    w.env.ledger().set_timestamp(1_500);
    w.settle(&[Op::Beat(7)]);
    w.env.ledger().set_timestamp(1_001 + SILENCE);
    assert!(w.escrow.try_reclaim(&1).is_err());
}

#[test]
fn an_operator_cannot_sit_on_money_by_staying_in_touch() {
    let w = World::playing(3);
    w.settle(&[Op::Kill(1, 2), Op::Fall(3)]);
    w.env.ledger().set_timestamp(1_000 + LONGEST);
    w.settle(&[Op::Beat(7)]);
    assert_eq!(
        w.escrow.try_reclaim(&1),
        Err(Ok(Error::OperatorActive.into()))
    );
    w.env.ledger().set_timestamp(1_001 + LONGEST);
    w.settle(&[Op::Beat(7)]);
    w.escrow.reclaim(&1);
    w.escrow.reclaim(&3);
    assert_eq!((w.wallet(0), w.wallet(2)), (STAKE * 11, STAKE * 10));
    assert_eq!(w.token.balance(&w.fee_to), 0);
    let room = w.escrow.room(&7).unwrap();
    assert_eq!((w.vault(), room.held, room.alive), (0, 0, 0));
    assert!(w.escrow.try_reclaim(&1).is_err());
}

#[test]
fn an_old_room_does_not_open_reclaim_for_whoever_just_came() {
    let w = world(3);
    w.stake(&w.players[0], 7, 1);
    w.stake(&w.players[1], 7, 2);
    w.settle(&[Op::Start(7)]);
    w.env.ledger().set_timestamp(1_001 + LONGEST);
    w.stake(&w.players[2], 7, 3);
    w.settle(&[Op::Beat(7)]);
    assert_eq!(
        w.escrow.try_reclaim(&3),
        Err(Ok(Error::OperatorActive.into()))
    );
    // Money that is won counts from the stake of the winner, not of the loser.
    w.settle(&[Op::Kill(3, 1)]);
    assert!(w.escrow.try_reclaim(&3).is_err());
    w.escrow.reclaim(&2);
    assert_eq!(w.vault(), STAKE * 2);
}

#[test]
fn only_the_operator_reports_and_only_the_player_stakes() {
    let w = world(1);
    let (env, player) = (&w.env, &w.players[0]);
    let ops = vec![env, Op::Refund(1)];
    let stranger = Address::generate(env);
    w.stake(player, 7, 1);
    let sign = |who: &Address, name: &'static str, args: soroban_sdk::Vec<soroban_sdk::Val>| {
        env.mock_auths(&[MockAuth {
            address: who,
            invoke: &MockAuthInvoke {
                contract: &w.escrow.address,
                fn_name: name,
                args,
                sub_invokes: &[],
            },
        }]);
    };
    sign(&stranger, "settle", (ops.clone(),).into_val(env));
    assert!(w.escrow.try_settle(&ops).is_err());
    let seat = w.seat(player, 8, 2, UNTIL);
    sign(
        &stranger,
        "stake",
        (player, 8u64, 2u64, UNTIL, &seat).into_val(env),
    );
    assert!(w.escrow.try_stake(player, &8, &2, &UNTIL, &seat).is_err());
    sign(&w.operator, "settle", (ops.clone(),).into_val(env));
    w.escrow.settle(&ops);
}

#[test]
fn a_bad_setup_is_refused() {
    let env = Env::default();
    let someone = Address::generate(&env);
    let day = 24 * 60 * 60;
    let made = |stake: i128, fee_bps: u32, silence: u64, longest: u64| {
        let config = Config {
            operator: someone.clone(),
            gate: BytesN::from_array(&env, &[0; 32]),
            token: someone.clone(),
            fee_to: someone.clone(),
            stake,
            fee_bps,
            silence,
            longest,
        };
        std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            env.register(Escrow, (config,));
        }))
        .is_ok()
    };
    assert!(made(1, 1_000, day, day));
    assert!(!made(0, 500, 600, day));
    assert!(!made(1, 1_001, 600, day));
    for bad in [0, day + 1, u64::MAX] {
        assert!(!made(1, 500, bad, day));
        assert!(!made(1, 500, 600, bad));
    }
}

#[test]
fn nobody_stakes_without_a_seat_of_their_own() {
    let w = world(2);
    let (me, other) = (&w.players[0], &w.players[1]);
    let refused = |player: &Address, room: u64, character: u64, until: u64, seat: &BytesN<64>| {
        let result = w.escrow.try_stake(player, &room, &character, &until, seat);
        assert!(result.is_err());
    };
    let seat = w.seat(me, 7, 1, 2_000);
    refused(me, 7, 1, 2_000, &BytesN::from_array(&w.env, &[0; 64]));
    refused(other, 7, 1, 2_000, &seat);
    refused(me, 8, 1, 2_000, &seat);
    refused(me, 7, 2, 2_000, &seat);
    refused(me, 7, 1, 2_001, &seat);
    assert_eq!(w.vault(), 0);
    w.env.ledger().set_timestamp(2_001);
    let late = w.escrow.try_stake(me, &7, &1, &2_000, &seat);
    assert_eq!(late, Err(Ok(Error::SeatExpired.into())));
    w.env.ledger().set_timestamp(2_000);
    w.escrow.stake(me, &7, &1, &2_000, &seat);
    refused(me, 7, 1, 2_000, &seat);
    assert_eq!(w.vault(), STAKE);
}

#[test]
fn a_seat_of_another_contract_is_worth_nothing() {
    let w = world(1);
    let place = (
        symbol_short!("seat"),
        Address::generate(&w.env),
        w.players[0].clone(),
        7u64,
        1u64,
        UNTIL,
    );
    let bytes: List<u8> = place.to_xdr(&w.env).iter().collect();
    let seat = BytesN::from_array(&w.env, &gate().sign(&bytes).to_bytes());
    assert!(w
        .escrow
        .try_stake(&w.players[0], &7, &1, &UNTIL, &seat)
        .is_err());
}

#[test]
fn a_wallet_that_refuses_money_stops_nobody_else() {
    let w = World::playing(4);
    w.accepts(0, false);
    // All in one report: the winner whose wallet refuses, a payout, a kill and a refund.
    w.settle(&[
        Op::Kill(1, 2),
        Op::Extract(1),
        Op::Extract(3),
        Op::Refund(4),
    ]);
    let owed = STAKE * 2 * 95 / 100;
    assert_eq!(w.wallet(2), STAKE * 9 + STAKE * 95 / 100);
    assert_eq!(w.wallet(3), STAKE * 10);
    assert_eq!(w.wallet(0), STAKE * 9);
    assert_eq!(w.escrow.character(&1).unwrap().status, Status::Owed);
    assert_eq!(w.balance(1), owed);
    assert_eq!(w.vault(), owed);
    let room = w.escrow.room(&7).unwrap();
    assert_eq!((room.alive, room.held), (0, owed));
}

#[test]
fn owed_money_waits_for_its_wallet_and_is_paid_once() {
    let w = World::playing(2);
    w.accepts(0, false);
    w.settle(&[Op::Refund(1)]);
    assert_eq!(w.balance(1), STAKE);
    let still = w.escrow.try_reclaim(&1);
    assert_eq!(still, Err(Ok(Error::WalletRefuses.into())));
    // The operator has no way to give it to somebody else.
    w.fails(&[Op::Kill(2, 1)], Error::NotAlive);
    w.fails(&[Op::Pick(1, 2)], Error::NotLoose);
    w.fails(&[Op::Extract(1)], Error::NotAlive);
    w.fails(&[Op::Fall(1)], Error::NotAlive);
    w.fails(&[Op::Refund(1)], Error::NothingHeld);
    w.accepts(0, true);
    // No silence needed: the operator is as alive as can be.
    w.settle(&[Op::Beat(7)]);
    w.escrow.reclaim(&1);
    assert_eq!(w.wallet(0), STAKE * 10);
    assert_eq!(w.escrow.room(&7).unwrap().held, STAKE);
    assert!(w.escrow.try_reclaim(&1).is_err());
    assert_eq!(w.vault(), STAKE);
}

#[test]
fn a_wallet_with_owed_money_can_play_on() {
    let w = World::playing(2);
    w.accepts(0, false);
    w.settle(&[Op::Extract(1)]);
    w.accepts(0, true);
    w.stake(&w.players[0], 7, 3);
    w.settle(&[Op::Kill(2, 3)]);
    w.escrow.reclaim(&1);
    assert_eq!(w.balance(2), STAKE * 2);
    assert_eq!(w.vault(), STAKE * 2);
}

/// Thousands of random reports: whatever the operator sends, the vault holds exactly what the
/// characters hold, and what left the vault never exceeds what came in.
fn random_reports(seeds: core::ops::Range<u64>) {
    let (mut owed, mut paid_later) = (0, 0);
    for seed in seeds {
        let w = world(8);
        w.env.cost_estimate().budget().reset_unlimited();
        let mut rng = seed * 7_919;
        let mut next = |n: u64| {
            rng = rng
                .wrapping_mul(6_364_136_223_846_793_005)
                .wrapping_add(1_442_695_040_888_963_407);
            (rng >> 33) % n
        };
        let mut staked = 0;
        for step in 1..=150u64 {
            if next(4) == 0 {
                let player = &w.players[next(8) as usize];
                let room = next(2) + 1;
                let seat = w.seat(player, room, step, UNTIL);
                if w.token.balance(player) >= STAKE
                    && w.escrow
                        .try_stake(player, &room, &step, &UNTIL, &seat)
                        .is_ok()
                {
                    staked += STAKE;
                }
            }
            w.accepts(next(8) as usize, next(2) == 0);
            if next(4) == 0 {
                let is_owed =
                    |c: &u64| w.escrow.character(c).map(|c| c.status) == Some(Status::Owed);
                let code = (1..=step).find(is_owed).unwrap_or(next(step) + 1);
                let was_owed = is_owed(&code);
                if w.escrow.try_reclaim(&code).is_ok() && was_owed {
                    paid_later += 1;
                }
            }
            let (a, b) = (next(step) + 1, next(step) + 1);
            let op = match next(8) {
                0 => Op::Start(next(2) + 1),
                1 | 2 => Op::Kill(a, b),
                3 => Op::Fall(a),
                4 => Op::Pick(a, b),
                5 => Op::Extract(a),
                6 => Op::Return(a),
                _ => Op::Refund(a),
            };
            let _ = w.escrow.try_settle(&vec![&w.env, op]);
            let held: i128 = (1..=step)
                .filter_map(|c| w.escrow.character(&c))
                .map(|c| c.balance)
                .sum();
            let rooms: i128 = (1..=2)
                .filter_map(|r| w.escrow.room(&r))
                .map(|r| r.held)
                .sum();
            assert_eq!(w.vault(), held);
            assert_eq!(rooms, held);
            assert!(w.vault() <= staked);
            owed += (1..=step)
                .filter_map(|c| w.escrow.character(&c))
                .filter(|c| c.status == Status::Owed)
                .count();
        }
    }
    // The runs cover wallets that refuse money and take it later.
    assert!(owed > 0 && paid_later > 0);
}

#[test]
fn money_is_conserved_under_random_reports_a() {
    random_reports(1..4);
}

#[test]
fn money_is_conserved_under_random_reports_b() {
    random_reports(4..7);
}

#[test]
fn money_is_conserved_under_random_reports_c() {
    random_reports(7..10);
}

#[test]
fn money_is_conserved_under_random_reports_d() {
    random_reports(10..13);
}
