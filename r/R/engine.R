# The QRandom mapping engine, version qr-engine/1.
#
# Turns a stream of random bytes into results. Every operation is deterministic
# given the bytes, so a proof (the request plus the bytes it used) can be re-run
# by anyone. These are the rules the QRandom service runs.
#
# - uint(bits): read ceil(bits/8) bytes big-endian, keep the low `bits` bits.
# - below(n): 0 if n == 1 (no bytes); else bits = bit length of n-1; repeat
#   uint(bits) until the value is < n (rejection sampling, no modulo bias).
# - ints: count x (lo + below(hi-lo+1)), or with unique a partial Fisher-Yates
#   over the virtual list lo..hi, in draw order.
# - pick: weighted choice; r = below(sum(weights)); the first index whose
#   running total exceeds r.
# - dice: for each group [count, sides], count x (1 + below(sides)).
# - batch: run each item in order on the same byte stream.
#
# R keeps whole numbers exactly up to 2^53. The service's own limits (numbers
# up to 2^50, ranges up to 2^48 values) sit inside that.

ENGINE_VERSION <- "qr-engine/1"

qr_engine_version <- function() ENGINE_VERSION

qr_byte_source <- function(data) {
  if (is.character(data)) data <- hex_to_raw(data)
  src <- new.env(parent = emptyenv())
  src$data <- as.raw(data)
  src$used <- 0
  class(src) <- "qr_byte_source"
  src
}

src_read <- function(src, n) {
  if (src$used + n > length(src$data)) stop("random byte source exhausted", call. = FALSE)
  chunk <- src$data[src$used + seq_len(n)]
  src$used <- src$used + n
  chunk
}

src_uint <- function(src, bits) {
  if (bits < 1 || bits > 53) stop("uint needs 1 to 53 bits, got ", bits, call. = FALSE)
  chunk <- as.numeric(src_read(src, (bits + 7) %/% 8))
  v <- 0
  for (b in chunk) v <- v * 256 + b
  v %% 2^bits
}

bit_length <- function(x) {
  bits <- 0
  while (x >= 1) {
    x <- floor(x / 2)
    bits <- bits + 1
  }
  bits
}

src_below <- function(src, n) {
  if (n < 1) stop("below(n) needs n >= 1", call. = FALSE)
  if (n == 1) return(0)
  bits <- bit_length(n - 1)
  repeat {
    v <- src_uint(src, bits)
    if (v < n) return(v)
  }
}

qr_engine_run <- function(spec, src) {
  if (!inherits(src, "qr_byte_source")) src <- qr_byte_source(src)
  op <- spec$op
  if (identical(op, "ints")) {
    lo <- as.numeric(spec$lo)
    hi <- as.numeric(spec$hi)
    count <- as.numeric(spec$count)
    span <- hi - lo + 1
    out <- vector("list", count)
    if (!isTRUE(spec$unique)) {
      for (i in seq_len(count)) out[[i]] <- lo + src_below(src, span)
      return(out)
    }
    swapped <- new.env(parent = emptyenv())
    key <- function(k) sprintf("%.0f", k)
    at <- function(k) {
      v <- swapped[[key(k)]]
      if (is.null(v)) k else v
    }
    for (i in seq_len(count) - 1) {
      j <- i + src_below(src, span - i)
      vj <- at(j)
      vi <- at(i)
      assign(key(j), vi, envir = swapped)
      assign(key(i), vj, envir = swapped)
      out[[i + 1]] <- lo + vj
    }
    return(out)
  }
  if (identical(op, "pick")) {
    ws <- as.numeric(unlist(spec$weights))
    r <- src_below(src, sum(ws))
    acc <- 0
    for (i in seq_along(ws)) {
      acc <- acc + ws[i]
      if (r < acc) return(i - 1)
    }
    stop("unreachable", call. = FALSE)
  }
  if (identical(op, "dice")) {
    return(lapply(spec$groups, function(g) {
      g <- as.numeric(unlist(g))
      rolls <- vector("list", g[1])
      for (k in seq_len(g[1])) rolls[[k]] <- 1 + src_below(src, g[2])
      rolls
    }))
  }
  if (identical(op, "batch")) {
    out <- vector("list", length(spec$items))
    for (k in seq_along(spec$items)) out[[k]] <- qr_engine_run(spec$items[[k]], src)
    return(out)
  }
  stop("unknown op: ", format(op), call. = FALSE)
}

# ---- small helpers shared by the other files

hex_to_raw <- function(hex) {
  hex <- tolower(hex)
  if (!nzchar(hex)) return(raw(0))
  if (nchar(hex) %% 2 != 0 || grepl("[^0-9a-f]", hex)) stop("not hex text", call. = FALSE)
  at <- seq(1, nchar(hex), by = 2)
  as.raw(strtoi(substring(hex, at, at + 1), 16L))
}

raw_to_hex <- function(x) paste(sprintf("%02x", as.integer(x)), collapse = "")

sha256_hex <- function(x) raw_to_hex(unclass(openssl::sha256(as.raw(x))))

# A decoded JSON value in one fixed form, so two equal values compare equal:
# every array a list, every number a double, objects in name order.
# loose = TRUE also reads a list of one plain value as that value, because R
# does not tell a single number from a list of one.
canon <- function(x, loose = FALSE) {
  if (is.null(x)) return(NULL)
  if (is.data.frame(x)) x <- lapply(seq_len(nrow(x)), function(i) unname(lapply(x, function(col) col[[i]])))
  if (is.list(x)) {
    out <- lapply(x, canon, loose = loose)
    if (!is.null(names(x)) && any(nzchar(names(x)))) return(out[order(names(out))])
    out <- unname(out)
    if (loose && length(out) == 1 && !is.list(out[[1]])) return(out[[1]])
    return(out)
  }
  if (is.factor(x)) x <- as.character(x)
  if (is.numeric(x)) x <- as.numeric(x)
  if (!is.null(names(x))) return(canon(as.list(x), loose = loose))
  x <- unname(x)
  if (length(x) == 1) return(x)
  canon(as.list(x), loose = loose)
}

same <- function(a, b, loose = FALSE) identical(canon(a, loose), canon(b, loose))
