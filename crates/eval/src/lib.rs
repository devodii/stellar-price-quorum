#![no_std]

mod classify;
mod config;
mod evaluate;
mod normalize;

pub use classify::classify;
pub use config::validate_config;
pub use evaluate::{evaluate, Outcome};
pub use normalize::normalize;

#[cfg(test)]
mod test;
