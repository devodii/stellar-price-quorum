#![no_std]

use quorum_sep40::{Asset, PriceFeedClient};
use soroban_sdk::{contract, contracterror, contractimpl, contracttype, Address, Env};

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    PriceUnavailable = 1,
    Overflow = 2,
}

#[contracttype]
enum Key {
    Admin,
    Oracle,
}

#[contract]
pub struct Consumer;

#[contractimpl]
impl Consumer {
    pub fn __constructor(env: Env, admin: Address, oracle: Address) {
        env.storage().instance().set(&Key::Admin, &admin);
        env.storage().instance().set(&Key::Oracle, &oracle);
    }

    pub fn set_oracle(env: Env, oracle: Address) {
        let admin: Address = env.storage().instance().get(&Key::Admin).unwrap();
        admin.require_auth();
        env.storage().instance().set(&Key::Oracle, &oracle);
    }

    pub fn oracle(env: Env) -> Address {
        env.storage().instance().get(&Key::Oracle).unwrap()
    }

    pub fn value(env: Env, asset: Asset, amount: i128) -> Result<i128, Error> {
        let feed = PriceFeedClient::new(&env, &Self::oracle(env.clone()));
        let price = feed.lastprice(&asset).ok_or(Error::PriceUnavailable)?;
        let scale = 10i128.checked_pow(feed.decimals()).ok_or(Error::Overflow)?;
        amount
            .checked_mul(price.price)
            .map(|v| v / scale)
            .ok_or(Error::Overflow)
    }
}

#[cfg(test)]
mod test;
