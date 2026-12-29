# Tests for qrandomorg. They run against the shared test cases in tests/vectors, which are
# copies of the files in the repository's vectors folder, and never call the real service.
library(qrandomorg)

ns <- asNamespace("qrandomorg")
same <- ns$same
vec <- function(name) jsonlite::fromJSON(file.path("vectors", name), simplifyVector = FALSE)
fails <- function(expr) inherits(try(expr, silent = TRUE), "try-error")

# ---- the engine must give the service's exact results on the shared test vectors
vectors <- vec("engine.json")
stopifnot(length(vectors) > 100)
for (v in vectors) {
  src <- qr_byte_source(v$bytes_hex)
  got <- qr_engine_run(v$spec, src)
  stopifnot(same(got, v$result), src$used == nchar(v$bytes_hex) / 2)
}
stopifnot(fails(qr_engine_run(list(op = "ints", lo = 1, hi = 6, count = 5, unique = FALSE), qr_byte_source(as.raw(1)))))

# ---- from the raw result to the API answer
proof <- function(tool, spec, result, ctx = list(), data = raw(0)) {
  list(id = "TEST", engine = "qr-engine/1", time = "2026-01-01T00:00:00.000Z", tool = tool, spec = spec, ctx = ctx, result = result,
       bytes_hex = ns$raw_to_hex(data), bytes_sha256 = ns$sha256_hex(data), segments = list())
}
cases <- vec("shape.json")$cases
stopifnot(length(cases) >= 16)
for (c in cases) {
  got <- qr_shape(proof(c$tool, list(), c$result, c$ctx))
  if (!same(got, c$want)) stop("shape differs for ", c$tool, " ", jsonlite::toJSON(c$ctx, auto_unbox = TRUE))
}

L <- function(...) list(...)
ints <- list(op = "ints", lo = 0, hi = 9, count = 1, unique = FALSE)
stopifnot(
  same(qr_shape(proof("api-coin", ints, L(1, 0))), L("heads", "tails")),
  same(qr_shape(proof("api-dice", list(), L(L(3, 4), L(20)))), list(rolls = L(L(3, 4), L(20)), total = 27)),
  same(qr_shape(proof("api-pick", ints, L(2, 0), list(items = L("a", "b", "c")))), L("c", "a")),
  same(qr_shape(proof("api-strings", ints, L(0, 1, 2, 2), list(chars = "xyz", length = 2))), L("xy", "zz")),
  same(qr_shape(proof("api-decimals", ints, L(5, 123456), list(places = 6))), L(0.000005, 0.123456)),
  same(qr_shape(proof("api-bytes", ints, L(0, 255), list(format = "hex"))), "00ff"),
  same(qr_shape(proof("api-bytes", ints, L(0, 255), list(format = "base64"))), "AP8="),
  same(qr_shape(proof("api-teams", ints, L(3, 0, 2, 1), list(items = L("a", "b", "c", "d"), teams = 2))), list(teams = L(L("d", "c"), L("a", "b")))),
  same(qr_shape(proof("api-cards", ints, L(0, 13, 51, 62), list(jokers = FALSE))), L("AS", "AH", "KC", "JS")),
  same(qr_shape(proof("api-cards", ints, L(52, 53, 54), list(jokers = TRUE))), L("JOKER", "JOKER", "AS")),
  same(qr_shape(proof("api-sets", list(), L(L(5, 1), L(9, 2)), list(sort = TRUE))), L(L(1, 5), L(2, 9))),
  same(qr_shape(proof("api-uuids", ints, as.list(0:15))), L("00010203-0405-4607-8809-0a0b0c0d0e0f")))

# weighted picks
ctx <- list(items = L("a", "b"), weights = L(1, 2), count = 2)
uniq <- list(op = "ints", lo = 0, hi = 2, count = 3, unique = TRUE)
rep2 <- list(op = "ints", lo = 0, hi = 2, count = 2, unique = FALSE)
stopifnot(same(qr_shape(proof("api-pick", uniq, L(2, 1, 0), ctx)), L("b", "a")),
          same(qr_shape(proof("api-pick", rep2, L(2, 2), ctx)), L("b", "b")))

# not an API call
stopifnot(is.null(qr_shape(proof("wheel", list(), 2))),
          is.null(qr_shape(proof("api-pick", list(), L(0), list(items_count = 5000)))))

# ---- a changed proof fails
spec <- list(op = "ints", lo = 1, hi = 6, count = 1, unique = FALSE)
good <- proof("number", spec, L(3), data = as.raw(2))
states <- function(p, ...) {
  r <- qr_verify(p, ...)
  stats::setNames(vapply(r$checks, function(c) c$state, ""), vapply(r$checks, function(c) c$name, ""))
}
change <- function(p, ...) {
  new <- list(...)
  p[names(new)] <- new
  p
}
stopifnot(states(good)[["bytes"]] == "ok", states(good)[["rerun"]] == "ok",
          states(change(good, result = L(4)))[["rerun"]] == "failed",
          states(change(good, bytes_hex = "03"))[["bytes"]] == "failed",
          states(change(good, engine = "qr-engine/9"))[["engine"]] == "failed",
          states(good, expect = 4)[["result"]] == "failed",
          states(good, expect = 3)[["result"]] == "ok",
          qr_verify(good)$failed)   # a proof that does not say where its bytes came from is not a pass

# ---- the timestamp reader
V <- vec("timestamp.json")
t1 <- qr_read_timestamp(V$ots_hex)
stopifnot(identical(t1$digest, V$record_sha256), same(t1$bitcoin, V$bitcoin),
          fails(qr_read_timestamp(raw(80))),
          fails(qr_read_timestamp(utils::head(ns$hex_to_raw(V$ots_hex), -5))))

# waiting is listed but not counted
report <- function(...) ns$new_report("X", lapply(list(...), function(x) list(name = x[1], state = x[2], detail = "")))
r <- report(c("bytes", "ok"), c("timestamp", "waiting"))
stopifnot(r$ok, r$state == "ok", r$waiting,
          !report(c("timestamp", "waiting"))$ok,
          report(c("bytes", "ok"), c("timestamp", "failed"))$state == "failed")

# ---- the chain of lock-in records, against a stand-in site
REC <- charToRaw('{"batch": "20270101-000000", "blocks": []}')
FP <- ns$sha256_hex(REC)
run_check <- function(files) {
  st <- ns$.state
  old <- st$get
  on.exit(st$get <- old)
  st$get <- function(url, timeout) {
    path <- sub("^.*example\\.test", "", url)
    f <- files[[path]]
    if (is.null(f)) stop(ns$http_error(404))
    if (is.raw(f)) f else charToRaw(as.character(jsonlite::toJSON(f, auto_unbox = TRUE)))
  }
  ns$chain_check("20270101-000000", REC, "https://example.test", 5)
}
day <- function(...) list(day = substr(..1, 1, 8), batches = lapply(list(...), function(i) list(batch = i)))
prev <- function(batch, fp) list(prev = list(batch = batch, sha256 = fp))
zeros <- strrep("0", 64)
# a site where 20270101-000000 is from before the chain: the next batch has no prev, and a list seals the earlier ones
older <- function(list_fp = NULL, held = FP) {
  lst <- charToRaw(as.character(jsonlite::toJSON(auto_unbox = TRUE, list(v = 1, through = "20270101-000130", n = 2,
    files = L(L("20270101-000000", held), L("20270101-000130", strrep("a", 64)))))))
  files <- list()
  files[["/data/commit/day/20270101.json"]] <- day("20270101-000000", "20270101-000130", "20270101-000300")
  files[["/data/commit/20270101-000130.json"]] <- list(blocks = list())
  files[["/data/commit/anchor.json"]] <- lst
  files[["/data/commit/20270101-000300.json"]] <- list(prev = list(batch = "20270101-000130", sha256 = strrep("b", 64)),
                                                       anchor = list(sha256 = if (is.null(list_fp)) ns$sha256_hex(lst) else list_fp))
  files
}
site <- function(...) {
  x <- list(...)
  stats::setNames(x[seq(2, length(x), by = 2)], unlist(x[seq(1, length(x), by = 2)]))
}
stopifnot(
  # sealed by the next batch
  run_check(site("/data/commit/day/20270101.json", day("20270101-000000", "20270101-000130"),
                 "/data/commit/20270101-000130.json", prev("20270101-000000", FP)))[1] == "ok",
  # next batch on a later day
  run_check(site("/data/commit/day/20270101.json", day("20270101-000000"),
                 "/data/commit/recent.json", list(days = L(list(day = "20270101"), list(day = "20270103"))),
                 "/data/commit/day/20270103.json", day("20270103-000500"),
                 "/data/commit/20270103-000500.json", prev("20270101-000000", FP)))[1] == "ok",
  # a changed record fails
  run_check(site("/data/commit/day/20270101.json", day("20270101-000000", "20270101-000130"),
                 "/data/commit/20270101-000130.json", prev("20270101-000000", zeros)))[1] == "failed",
  # the newest batch waits
  run_check(site("/data/commit/day/20270101.json", day("20270101-000000"),
                 "/data/commit/recent.json", list(days = L(list(day = "20270101")))))[1] == "waiting",
  # unreadable lists wait
  run_check(list())[1] == "waiting",
  # a changed list fails, and so does a changed earlier record
  run_check(older(list_fp = zeros))[1] == "failed",
  run_check(older(held = zeros))[1] == "failed")
before <- run_check(site("/data/commit/day/20270101.json", day("20270101-000000", "20270101-000130"),
                         "/data/commit/20270101-000130.json", list(blocks = list())))
sealed <- run_check(older())
stopifnot(before[1] == "waiting", grepl("before", before[2]), sealed[1] == "ok", grepl("older than the chain", sealed[2]))

# ---- the local secret helpers: the mixing stream and the shapes of what they build
Q <- as.raw(0:63)
LOC <- as.raw(100:131)
want <- c(as.raw(unclass(openssl::sha256(c(Q, as.raw(rep(0, 8))), key = LOC))),
          as.raw(unclass(openssl::sha256(c(Q, as.raw(c(rep(0, 7), 1))), key = LOC))))
stopifnot(identical(ns$mixer_read(ns$new_mixer(Q, LOC), 64), want), fails(ns$new_mixer(charToRaw("short"))))
m <- ns$new_mixer(Q)
stopifnot(setequal(vapply(1:4000, function(i) ns$mixer_below(m, 62), 0), 0:61), ns$mixer_below(m, 1000) < 1000)
for (i in 1:50) {
  p <- ns$build_password(m, 4)
  stopifnot(grepl("[a-z]", p), grepl("[A-Z]", p), grepl("[0-9]", p), grepl("[^a-zA-Z0-9]", p))
}
stopifnot(
  grepl("^[a-km-zA-NP-Z2-9]{30}$", ns$build_password(m, 30, symbols = FALSE, exclude = "l1O0")),
  grepl("^[0-9a-f]{64}$", ns$build_token(m)),
  grepl("^sk_[A-Za-z0-9_-]{32}$", ns$build_token(m, 24, "base64url", "sk_")),
  grepl("^[0-9A-Za-z]{43}$", ns$build_token(m, format = "base62")),
  nchar(ns$build_secret_key(m, "django")) == 50,
  grepl("^[0-9a-f]{128}$", ns$build_secret_key(m, "rails")),
  length(openssl::base64_decode(substring(ns$build_secret_key(m, "laravel"), 8))) == 32,
  all(vapply(ns$SECRET_KINDS, function(k) nchar(ns$build_secret_key(m, k)) >= 32, TRUE)))
cs <- ns$build_codes(m, 500, 8)
stopifnot(length(unique(cs)) == 500, all(grepl("^[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$", cs)),
          fails(ns$build_codes(m, 1000, 4, 0, "digits")), fails(ns$build_password(m, 2)), fails(ns$build_secret_key(m, "nope")))

cat("all tests passed\n")
