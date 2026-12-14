use crate::{evaluate_json, normalize_json};
use std::{ptr, slice};

fn pack(output: String) -> u64 {
    let bytes = output.into_bytes().into_boxed_slice();
    let len = bytes.len() as u64;
    let ptr = Box::into_raw(bytes) as *mut u8 as u64;
    (ptr << 32) | len
}

/// # Safety
/// `ptr` must come from `quorum_alloc` with the same `len` and not be freed twice.
unsafe fn input<'a>(ptr: *const u8, len: usize) -> &'a [u8] {
    slice::from_raw_parts(ptr, len)
}

#[no_mangle]
pub extern "C" fn quorum_alloc(len: usize) -> *mut u8 {
    Box::into_raw(vec![0u8; len].into_boxed_slice()) as *mut u8
}

/// # Safety
/// `ptr` and `len` must describe a buffer returned by this module and not yet freed.
#[no_mangle]
pub unsafe extern "C" fn quorum_free(ptr: *mut u8, len: usize) {
    drop(Box::from_raw(ptr::slice_from_raw_parts_mut(ptr, len)));
}

/// # Safety
/// See [`input`].
#[no_mangle]
pub unsafe extern "C" fn quorum_evaluate(ptr: *const u8, len: usize) -> u64 {
    pack(evaluate_json(input(ptr, len)))
}

/// # Safety
/// See [`input`].
#[no_mangle]
pub unsafe extern "C" fn quorum_normalize(ptr: *const u8, len: usize) -> u64 {
    pack(normalize_json(input(ptr, len)))
}
