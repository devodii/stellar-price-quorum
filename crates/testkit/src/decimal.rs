use core::fmt;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ScaleError {
    Empty,
    Malformed(String),
    TooManyDecimals { input: String, decimals: u32 },
    Overflow(String),
}

impl fmt::Display for ScaleError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            ScaleError::Empty => write!(f, "price string is empty"),
            ScaleError::Malformed(s) => {
                write!(f, "price {s:?} is not a plain decimal like \"0.2513\"")
            }
            ScaleError::TooManyDecimals { input, decimals } => write!(
                f,
                "price {input:?} has more than {decimals} significant decimals for this oracle"
            ),
            ScaleError::Overflow(s) => write!(f, "price {s:?} does not fit in an i128"),
        }
    }
}

pub fn try_scale(input: &str, decimals: u32) -> Result<i128, ScaleError> {
    if input.is_empty() {
        return Err(ScaleError::Empty);
    }
    let (int_part, frac_part) = match input.split_once('.') {
        Some((i, f)) => (i, Some(f)),
        None => (input, None),
    };
    let digits = |s: &str| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit());
    if !digits(int_part) || frac_part.is_some_and(|f| !digits(f)) {
        return Err(ScaleError::Malformed(input.to_string()));
    }
    let frac = frac_part.unwrap_or("");
    let keep = (decimals as usize).min(frac.len());
    if frac[keep..].bytes().any(|b| b != b'0') {
        return Err(ScaleError::TooManyDecimals {
            input: input.to_string(),
            decimals,
        });
    }
    let overflow = || ScaleError::Overflow(input.to_string());
    let pow = |n: u32| 10i128.checked_pow(n).ok_or_else(overflow);
    let int_val: i128 = int_part.parse().map_err(|_| overflow())?;
    let frac_val: i128 = if keep == 0 {
        0
    } else {
        frac[..keep].parse().map_err(|_| overflow())?
    };
    int_val
        .checked_mul(pow(decimals)?)
        .and_then(|v| v.checked_add(frac_val.checked_mul(pow(decimals - keep as u32).ok()?)?))
        .ok_or_else(overflow)
}

pub fn scale(input: &str, decimals: u32) -> i128 {
    try_scale(input, decimals).unwrap_or_else(|e| panic!("{e}"))
}

pub fn rescale(price: i128, from: u32, to: u32) -> i128 {
    if from == to {
        return price;
    }
    let diff = from.abs_diff(to);
    let factor = 10i128
        .checked_pow(diff)
        .unwrap_or_else(|| panic!("cannot rescale between {from} and {to} decimals"));
    if to > from {
        price
            .checked_mul(factor)
            .unwrap_or_else(|| panic!("price {price} overflows when rescaled to {to} decimals"))
    } else {
        price / factor
    }
}
