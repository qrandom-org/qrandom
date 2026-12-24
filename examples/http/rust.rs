// Five numbers from 1 to 100 in Rust, as plain text. Set QRANDOM_KEY to your API key first.
//
// Cargo.toml:
//   [dependencies]
//   ureq = "2"
fn main() -> Result<(), Box<dyn std::error::Error>> {
    let key = std::env::var("QRANDOM_KEY")?;
    let response = ureq::get("https://www.qrandom.org/api/v1/integers")
        .query("min", "1")
        .query("max", "100")
        .query("count", "5")
        .query("output", "text")
        .set("x-api-key", &key)
        .call()?;
    let proof = response.header("x-proof-url").unwrap_or("").to_string();
    print!("{}", response.into_string()?);
    println!("Proof: {proof}");
    Ok(())
}
