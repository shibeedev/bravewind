#![cfg(test)]
extern crate std;

use super::*;
use soroban_sdk::{
    testutils::{Address as _, Ledger, MockAuth, MockAuthInvoke},
    token::{StellarAssetClient, TokenClient},
    vec, IntoVal,
};
use std::vec::Vec as List;

const STAKE: i128 = 100_000_000;
const SILENCE: u64 = 600;

struct World<'a> {
    env: Env,
    escrow: EscrowClient<'a>,
    token: TokenClient<'a>,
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
    let config = Config {
        operator: operator.clone(),
        token: asset.address(),
        fee_to: fee_to.clone(),
        stake: STAKE,
        fee_bps: 500,
        silence: SILENCE,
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
            w.escrow.stake(player, &7, &(i as u64 + 1));
        }
        w.settle(&[Op::Start(7)]);
        w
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
fn loose_money_nobody_took_returns_without_a_fee() {
    let w = World::playing(2);
    w.settle(&[Op::Fall(2), Op::Extract(1), Op::Refund(2)]);
    assert_eq!(w.wallet(1), STAKE * 10);
    assert_eq!(w.vault(), 0);
}

#[test]
fn cancelling_the_wait_returns_the_whole_stake() {
    let w = world(1);
    w.escrow.stake(&w.players[0], &7, &1);
    w.settle(&[Op::Refund(1)]);
    assert_eq!(w.wallet(0), STAKE * 10);
    assert_eq!(w.token.balance(&w.fee_to), 0);
}

#[test]
fn nobody_wins_or_leaves_before_the_match_starts() {
    let w = world(2);
    w.escrow.stake(&w.players[0], &7, &1);
    w.escrow.stake(&w.players[1], &7, &2);
    w.fails(&[Op::Kill(1, 2)], Error::NotStarted);
    w.fails(&[Op::Fall(1)], Error::NotStarted);
    w.fails(&[Op::Extract(1)], Error::NotStarted);
}

#[test]
fn a_room_never_holds_more_than_ten() {
    let w = world(11);
    for i in 0..10 {
        w.escrow.stake(&w.players[i], &7, &(i as u64 + 1));
    }
    let extra = w.escrow.try_stake(&w.players[10], &7, &11);
    assert_eq!(extra, Err(Ok(Error::RoomFull.into())));
    w.settle(&[Op::Start(7), Op::Kill(1, 2)]);
    w.escrow.stake(&w.players[10], &7, &11);
}

#[test]
fn one_wallet_has_one_character_in_a_room() {
    let w = World::playing(2);
    let again = w.escrow.try_stake(&w.players[0], &7, &9);
    assert_eq!(again, Err(Ok(Error::AlreadyInRoom.into())));
    w.escrow.stake(&w.players[0], &8, &9);
    w.settle(&[Op::Kill(2, 1)]);
    w.escrow.stake(&w.players[0], &7, &10);
}

#[test]
fn a_character_code_is_used_once() {
    let w = World::playing(2);
    let again = w.escrow.try_stake(&w.players[0], &8, &2);
    assert_eq!(again, Err(Ok(Error::CharacterExists.into())));
}

#[test]
fn money_never_crosses_rooms() {
    let w = world(2);
    w.escrow.stake(&w.players[0], &7, &1);
    w.escrow.stake(&w.players[1], &8, &2);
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
fn only_the_operator_reports_and_only_the_player_stakes() {
    let w = world(1);
    let (env, player) = (&w.env, &w.players[0]);
    let ops = vec![env, Op::Refund(1)];
    let stranger = Address::generate(env);
    w.escrow.stake(player, &7, &1);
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
    sign(&stranger, "stake", (player, 8u64, 2u64).into_val(env));
    assert!(w.escrow.try_stake(player, &8, &2).is_err());
    sign(&w.operator, "settle", (ops.clone(),).into_val(env));
    w.escrow.settle(&ops);
}

#[test]
fn a_bad_setup_is_refused() {
    let env = Env::default();
    let someone = Address::generate(&env);
    for (stake, fee_bps, silence) in [(0, 500, 600), (1, 10_000, 600), (1, 500, 0)] {
        let config = Config {
            operator: someone.clone(),
            token: someone.clone(),
            fee_to: someone.clone(),
            stake,
            fee_bps,
            silence,
        };
        let made = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            env.register(Escrow, (config,));
        }));
        assert!(made.is_err());
    }
}

/// Thousands of random reports: whatever the operator sends, the vault holds exactly what the
/// characters hold, and what left the vault never exceeds what came in.
fn random_reports(seeds: core::ops::Range<u64>) {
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
                if w.token.balance(player) >= STAKE
                    && w.escrow.try_stake(player, &(next(2) + 1), &step).is_ok()
                {
                    staked += STAKE;
                }
            }
            let (a, b) = (next(step) + 1, next(step) + 1);
            let op = match next(7) {
                0 => Op::Start(next(2) + 1),
                1 | 2 => Op::Kill(a, b),
                3 => Op::Fall(a),
                4 => Op::Pick(a, b),
                5 => Op::Extract(a),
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
        }
    }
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
