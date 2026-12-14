use quorum_eval::{aggregate, classify, normalize, Aggregate, Read, Reading};
use quorum_types::{
    ErrorResponse, EvaluateRequest, EvaluateResponse, NormalizeRequest, NormalizeResponse,
    PricePoint, RawReading, ReadState,
};
use serde::{de::DeserializeOwned, Serialize};

type Failure = String;

fn parse_price(text: &str) -> Result<i128, Failure> {
    text.parse().map_err(|_| format!("{text:?} is not an i128"))
}

fn read_of(raw: &RawReading) -> Result<Read, Failure> {
    match (&raw.state, &raw.price) {
        (Some(ReadState::Broken), _) => Ok(Read::Broken),
        (Some(ReadState::Missing), _) | (None, None) => Ok(Read::Missing),
        (None, Some(price)) => Ok(Read::Price {
            price: parse_price(price)?,
            timestamp: raw.timestamp,
            decimals: raw.decimals,
        }),
    }
}

fn point_of(reading: &Reading) -> quorum_types::Reading {
    quorum_types::Reading {
        status: reading.status,
        price: reading.price.to_string(),
        timestamp: reading.timestamp,
    }
}

fn response_of(readings: &[Reading], summary: Aggregate) -> EvaluateResponse {
    EvaluateResponse {
        readings: readings.iter().map(point_of).collect(),
        healthy: summary.healthy,
        consensus: summary.consensus.map(|c| PricePoint {
            price: c.price.to_string(),
            timestamp: c.timestamp,
        }),
        outcome: summary.outcome,
        spread_bps: summary.spread_bps.map(|s| s.to_string()),
    }
}

fn evaluate(request: EvaluateRequest) -> Result<EvaluateResponse, Failure> {
    let readings = request
        .sources
        .iter()
        .map(|raw| {
            let read = read_of(raw)?;
            Ok(classify(
                read,
                request.out_decimals,
                request.now,
                request.max_age,
            ))
        })
        .collect::<Result<Vec<_>, Failure>>()?;
    let summary = aggregate(
        request.policy,
        request.min_sources,
        request.max_deviation_bps,
        &readings,
    )
    .map_err(|_| {
        format!(
            "at most {} sources are supported",
            quorum_types::MAX_SOURCES
        )
    })?;
    Ok(response_of(&readings, summary))
}

fn scale(request: NormalizeRequest) -> Result<NormalizeResponse, Failure> {
    let price = normalize(parse_price(&request.price)?, request.from, request.to);
    Ok(NormalizeResponse {
        price: price.map(|p| p.to_string()),
    })
}

fn respond<Req, Res>(input: &[u8], handle: fn(Req) -> Result<Res, Failure>) -> String
where
    Req: DeserializeOwned,
    Res: Serialize,
{
    let outcome = serde_json::from_slice::<Req>(input)
        .map_err(|e| e.to_string())
        .and_then(handle)
        .and_then(|res| serde_json::to_string(&res).map_err(|e| e.to_string()));
    outcome.unwrap_or_else(|error| {
        serde_json::to_string(&ErrorResponse { error }).expect("an error response always encodes")
    })
}

pub fn evaluate_json(input: &[u8]) -> String {
    respond(input, evaluate)
}

pub fn normalize_json(input: &[u8]) -> String {
    respond(input, scale)
}
