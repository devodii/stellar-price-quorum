pub fn normalize(price: i128, from: u32, to: u32) -> Option<i128> {
    if from == to {
        return Some(price);
    }
    let factor = 10i128.checked_pow(from.abs_diff(to))?;
    if to > from {
        price.checked_mul(factor)
    } else {
        Some(price / factor)
    }
}
