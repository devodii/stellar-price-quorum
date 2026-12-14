#[cfg(target_arch = "wasm32")]
mod ffi;
mod handlers;

pub use handlers::{evaluate_json, normalize_json};

#[cfg(test)]
mod test;
