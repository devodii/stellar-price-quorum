#![no_std]

mod aggregate;
mod classify;
mod config;
mod normalize;

pub use aggregate::{aggregate, Aggregate, Consensus, TooManyReadings};
pub use classify::{classify, Read, Reading};
pub use config::validate_config;
pub use normalize::normalize;

#[cfg(test)]
mod test;
