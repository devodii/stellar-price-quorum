use quorum_types::{RouterError, BPS_SCALE, MAX_SOURCES};

pub fn validate_config(
    sources: usize,
    min_sources: u32,
    max_age: u64,
    max_deviation_bps: u32,
    is_duplicate: impl Fn(usize, usize) -> bool,
) -> Result<(), RouterError> {
    if sources == 0 {
        return Err(RouterError::InvalidConfig);
    }
    if sources > MAX_SOURCES as usize {
        return Err(RouterError::TooManySources);
    }
    let sensible = (1..=sources).contains(&(min_sources as usize))
        && max_age > 0
        && (1..=BPS_SCALE).contains(&max_deviation_bps);
    if !sensible {
        return Err(RouterError::InvalidConfig);
    }
    let any_duplicate = (0..sources).any(|i| (i + 1..sources).any(|j| is_duplicate(i, j)));
    if any_duplicate {
        return Err(RouterError::DuplicateSource);
    }
    Ok(())
}
