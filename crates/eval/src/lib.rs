#![no_std]

mod classify;
mod config;
mod evaluate;
mod normalize;

pub use classify::classify;
pub use config::validate_config;
pub use evaluate::evaluate;
pub use normalize::normalize;
pub use quorum_types::Outcome;

#[cfg(test)]
mod test;
