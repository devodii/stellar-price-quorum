#![no_std]

#[cfg(feature = "serde")]
extern crate alloc;

mod generated;

pub use generated::*;
