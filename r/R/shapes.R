# Fixed public rules that turn a raw draw into the answer of the newer API endpoints.
#
# A proof stores whole numbers only. Anyone can rebuild the answer from them with
# these rules, so every step here uses arithmetic that gives the same bits in every
# language: + - * / and square root on IEEE 754 doubles, in a fixed order. The
# logarithm and cosine are written out as series for that reason; a library log()
# or cos() may differ in the last bit from one machine to the next.

LN2 <- 0.6931471805599453
HALF_PI <- 1.5707963267948966
SQRT2 <- 1.4142135623730951

# Natural log of n / 2^48, for whole numbers n from 1 to 2^48.
ln_unit <- function(n) {
  m <- as.numeric(n)
  e <- rep(-48, length(m))
  repeat {
    big <- m >= 2
    if (!any(big)) break
    m[big] <- m[big] / 2
    e[big] <- e[big] + 1
  }
  big <- m > SQRT2
  m[big] <- m[big] / 2
  e[big] <- e[big] + 1
  s <- (m - 1) / (m + 1)
  s2 <- s * s
  acc <- 0
  for (k in seq(25, 1, by = -2)) acc <- acc * s2 + 1 / k   # s + s^3/3 + ... + s^25/25, summed from the small end
  e * LN2 + 2 * s * acc
}

sin_series <- function(x) {
  x2 <- x * x
  acc <- 0
  for (k in seq(19, 3, by = -2)) acc <- (acc + 1) * (-x2 / (k * (k - 1)))   # terms to x^19, for 0 <= x <= pi/4
  x * (acc + 1)
}

cos_series <- function(x) {
  x2 <- x * x
  acc <- 0
  for (k in seq(18, 2, by = -2)) acc <- (acc + 1) * (-x2 / (k * (k - 1)))   # terms to x^18
  acc + 1
}

# cos(2 * pi * b / 2^48) for whole numbers b from 0 to 2^48 - 1.
cos_turn <- function(b) {
  b <- as.numeric(b)
  q <- b %/% 2^46
  t <- (b %% 2^46) / 2^46               # where in the quarter turn, 0 up to 1
  far <- t > 0.5
  x <- ifelse(far, (1 - t) * HALF_PI, t * HALF_PI)
  sn <- sin_series(x)
  cs <- cos_series(x)
  c <- ifelse(far, sn, cs)
  s <- ifelse(far, cs, sn)
  ifelse(q == 0, c, ifelse(q == 1, -s, ifelse(q == 2, -c, s)))
}

pow10 <- function(places) {
  p <- 1
  for (i in seq_len(places)) p <- p * 10
  p
}

# Box-Muller: each pair of 48-bit numbers gives one value, rounded to the asked decimal places.
shape_gaussian <- function(r, mean, sd, places) {
  r <- as.numeric(r)
  n <- length(r) %/% 2
  if (n == 0) return(numeric(0))
  a <- r[2 * seq_len(n) - 1]
  b <- r[2 * seq_len(n)]
  p <- pow10(places)
  z <- sqrt(-2 * ln_unit(a + 1)) * cos_turn(b)
  floor((mean + sd * z) * p + 0.5) / p
}

# Bytes read as one big number, first byte first; extra low bits are dropped.
shape_seed <- function(r, bits) {
  all_bits <- as.integer(vapply(as.integer(r), function(x) rev(as.integer(intToBits(x))[1:8]), integer(8)))
  kept <- all_bits[seq_len(bits)]
  padded <- c(rep(0L, (4 - bits %% 4) %% 4), kept)
  nibbles <- matrix(padded, nrow = 4)
  hex <- paste(sprintf("%x", as.integer(colSums(nibbles * c(8L, 4L, 2L, 1L)))), collapse = "")
  digits <- 0L                            # decimal digits, lowest first
  for (bit in kept) {
    digits <- digits * 2L
    digits[1] <- digits[1] + bit
    carry <- digits %/% 10L
    digits <- digits %% 10L
    while (any(carry > 0L)) {
      digits <- c(digits, 0L) + c(0L, carry)
      carry <- digits %/% 10L
      digits <- digits %% 10L
    }
    while (length(digits) > 1 && digits[length(digits)] == 0L) digits <- digits[-length(digits)]
  }
  list(seed = paste(rev(digits), collapse = ""), hex = hex, bits = bits)
}

# RFC 9562 version 7: 48 bits of time in milliseconds, then 74 random bits from ten drawn bytes.
shape_uuid7 <- function(b, ms) {
  b <- as.integer(b)
  h <- paste0(sprintf("%06x%06x", as.integer(ms %/% 2^24), as.integer(ms %% 2^24)),
              sprintf("%02x%02x", bitwOr(0x70L, bitwAnd(b[1], 0x0FL)), b[2]),
              sprintf("%02x", bitwOr(0x80L, bitwAnd(b[3], 0x3FL))),
              paste(sprintf("%02x", b[4:10]), collapse = ""))
  paste(substr(h, 1, 8), substr(h, 9, 12), substr(h, 13, 16), substr(h, 17, 20), substr(h, 21, 32), sep = "-")
}

# Permuted blocks. A block holds each arm as many times as its ratio share, repeated to fill the block.
# Each block's drawn order places those slots; people take the slots in the order they were listed.
shape_assign <- function(r, ids, arms, ratio, block) {
  unit <- rep(seq_along(ratio), times = ratio)
  slots <- unit[(seq_len(block) - 1) %% length(unit) + 1]
  counts <- stats::setNames(as.list(rep(0, length(arms))), arms)
  pairs <- vector("list", length(ids))
  for (p in seq_along(ids) - 1) {
    order <- as.numeric(unlist(r[[p %/% block + 1]]))
    arm <- arms[slots[order[p %% block + 1] + 1]]
    pairs[[p + 1]] <- list(ids[[p + 1]], arm)
    counts[[arm]] <- counts[[arm]] + 1
  }
  list(assignments = pairs, counts = counts)
}
