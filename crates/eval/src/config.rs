use quorum_types::{AssetConfig, RouterError, BPS_SCALE, MAX_SOURCES};

pub fn validate_config(config: &AssetConfig) -> Result<(), RouterError> {
    let count = config.sources.len();
    if count == 0 {
        return Err(RouterError::InvalidConfig);
    }
    if count > MAX_SOURCES {
        return Err(RouterError::TooManySources);
    }
    if config.min_sources < 1
        || config.min_sources > count
        || config.max_age == 0
        || config.max_deviation_bps < 1
        || config.max_deviation_bps > BPS_SCALE
    {
        return Err(RouterError::InvalidConfig);
    }
    for i in 0..count {
        let a = config.sources.get(i).unwrap();
        for j in (i + 1)..count {
            let b = config.sources.get(j).unwrap();
            if a.oracle == b.oracle && a.asset == b.asset {
                return Err(RouterError::DuplicateSource);
            }
        }
    }
    Ok(())
}
