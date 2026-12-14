use crate::{evaluate_json, normalize_json};
use quorum_types::{ErrorResponse, EvaluateResponse, NormalizeResponse, Outcome, Vector};

#[test]
fn every_shared_vector_passes() {
    let vectors: Vec<Vector> =
        serde_json::from_str(include_str!("../../../fixtures/vectors.json")).unwrap();
    assert!(vectors.len() >= 12);
    for vector in vectors {
        let request = serde_json::to_vec(&vector.request).unwrap();
        let response: EvaluateResponse = serde_json::from_str(&evaluate_json(&request)).unwrap();
        assert_eq!(
            response.consensus, vector.expect,
            "vector {:?}",
            vector.name
        );
        let statuses: Vec<_> = response.readings.iter().map(|r| r.status).collect();
        assert_eq!(
            statuses, vector.statuses,
            "statuses for vector {:?}",
            vector.name
        );
        assert_eq!(response.outcome == Outcome::Ok, vector.expect.is_some());
    }
}

#[test]
fn normalize_scales_and_reports_overflow_as_null() {
    let scaled: NormalizeResponse =
        serde_json::from_str(&normalize_json(br#"{"price":"25140000","from":8,"to":14}"#)).unwrap();
    assert_eq!(scaled.price.as_deref(), Some("25140000000000"));
    let overflow =
        normalize_json(br#"{"price":"170141183460469231731687303715884105727","from":0,"to":1}"#);
    assert_eq!(overflow, r#"{"price":null}"#);
}

fn error_of(output: String) -> String {
    serde_json::from_str::<ErrorResponse>(&output)
        .unwrap()
        .error
}

#[test]
fn bad_requests_become_error_responses_instead_of_panics() {
    assert!(error_of(evaluate_json(b"not json")).contains("expected"));
    assert!(error_of(evaluate_json(br#"{"unknown":1}"#)).contains("unknown field"));
    assert!(
        error_of(normalize_json(br#"{"price":"abc","from":1,"to":2}"#)).contains("not an i128")
    );
    let too_many = format!(
        r#"{{"policy":"median","out_decimals":14,"now":1,"max_age":1,"min_sources":1,"max_deviation_bps":1,"sources":[{}]}}"#,
        [r#"{"decimals":14,"price":"1","timestamp":1}"#; 6].join(",")
    );
    assert!(error_of(evaluate_json(too_many.as_bytes())).contains("at most 5"));
}
