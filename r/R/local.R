# Secrets built on your own machine: passwords, tokens, framework keys and codes.
#
# Nothing made here is sent anywhere. One call fetches private quantum bytes (no proof,
# nothing kept), they are mixed with randomness from your own operating system, and the
# secret is built locally from the mix. Neither source alone decides the result: it is as
# strong as the stronger of the two.

LOWER <- "abcdefghijklmnopqrstuvwxyz"
UPPER <- "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
DIGITS <- "0123456789"
SYMBOLS <- "!@#$%^&*()-_=+[]{};:,.?"
DJANGO <- "abcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*(-_=+)"
BASE62 <- paste0(DIGITS, UPPER, LOWER)
CODE_SETS <- list(safe = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ", alnum = paste0(UPPER, DIGITS), letters = UPPER, digits = DIGITS)
SECRET_KINDS <- c("jwt256", "jwt384", "jwt512", "nextauth", "django", "laravel", "rails", "flask", "express", "symfony")

split_chars <- function(s) strsplit(s, "")[[1]]

b64 <- function(b) as.character(openssl::base64_encode(b))
b64url <- function(b) sub("=+$", "", chartr("+/", "-_", b64(b)))

# A byte stream keyed by local randomness and fed with quantum bytes: HMAC-SHA256(local, quantum + counter).
new_mixer <- function(quantum, local = NULL) {
  if (length(quantum) < 32) stop("need at least 32 quantum bytes", call. = FALSE)
  m <- new.env(parent = emptyenv())
  m$key <- if (is.null(local)) openssl::rand_bytes(32) else as.raw(local)
  m$q <- as.raw(quantum)
  m$n <- 0
  m$buf <- raw(0)
  m
}

mixer_read <- function(m, n) {
  while (length(m$buf) < n) {
    counter <- as.raw((m$n %/% 256^(7:0)) %% 256)
    m$buf <- c(m$buf, as.raw(unclass(openssl::sha256(c(m$q, counter), key = m$key))))
    m$n <- m$n + 1
  }
  out <- m$buf[seq_len(n)]
  m$buf <- m$buf[-seq_len(n)]
  out
}

# A whole number from 0 to k - 1, every value equally likely (k up to 65,536).
mixer_below <- function(m, k) {
  if (k < 1 || k > 65536) stop("k must be 1 to 65,536", call. = FALSE)
  size <- if (k <= 256) 1 else 2
  top <- 256^size - (256^size) %% k
  repeat {
    b <- as.numeric(mixer_read(m, size))
    v <- if (size == 1) b else b[1] * 256 + b[2]
    if (v < top) return(v %% k)
  }
}

mixer_text <- function(m, chars, length) {
  set <- if (length(chars) == 1) split_chars(chars) else chars
  paste(vapply(seq_len(length), function(i) set[mixer_below(m, length(set)) + 1], ""), collapse = "")
}

build_password <- function(m, length = 20, lower = TRUE, upper = TRUE, digits = TRUE, symbols = TRUE, exclude = "") {
  sets <- list(LOWER, UPPER, DIGITS, SYMBOLS)[c(lower, upper, digits, symbols)]
  drop <- split_chars(exclude)
  sets <- lapply(sets, function(s) setdiff(split_chars(s), drop))
  sets <- sets[lengths(sets) > 0]
  if (length(sets) == 0) stop("switch on at least one kind of character", call. = FALSE)
  if (length < length(sets) || length > 256) stop("length must be ", length(sets), " to 256", call. = FALSE)
  chars <- unlist(sets)
  repeat {                              # drawn again until every chosen kind is present: all such passwords stay equally likely
    p <- mixer_text(m, chars, length)
    got <- split_chars(p)
    if (all(vapply(sets, function(s) any(got %in% s), TRUE))) return(p)
  }
}

build_token <- function(m, nbytes = 32, format = "hex", prefix = "") {
  if (nbytes < 16 || nbytes > 1024) stop("nbytes must be 16 to 1,024", call. = FALSE)
  body <- switch(format,
    hex = raw_to_hex(mixer_read(m, nbytes)),
    base64url = b64url(mixer_read(m, nbytes)),
    base62 = mixer_text(m, BASE62, ceiling(nbytes * 8 * 1000 / 5954)),   # as many characters as hold the same number of bits
    stop("format must be hex, base64url or base62", call. = FALSE))
  paste0(prefix, body)
}

build_secret_key <- function(m, kind = "django") {
  switch(kind,
    jwt256 = b64url(mixer_read(m, 32)),
    jwt384 = b64url(mixer_read(m, 48)),
    jwt512 = b64url(mixer_read(m, 64)),
    nextauth = b64(mixer_read(m, 32)),
    django = mixer_text(m, DJANGO, 50),
    laravel = paste0("base64:", b64(mixer_read(m, 32))),
    rails = raw_to_hex(mixer_read(m, 64)),
    flask = raw_to_hex(mixer_read(m, 32)),
    express = b64url(mixer_read(m, 32)),
    symfony = raw_to_hex(mixer_read(m, 16)),
    stop("kind must be one of: ", paste(SECRET_KINDS, collapse = ", "), call. = FALSE))
}

build_codes <- function(m, count = 10, length = 12, group = 4, chars = "safe", prefix = "") {
  if (!is.null(CODE_SETS[[chars]])) chars <- CODE_SETS[[chars]]
  set <- unique(split_chars(chars))
  if (length(set) < 2) stop("chars must hold at least 2 different characters", call. = FALSE)
  if (count < 1 || count > 10000 || length < 4 || length > 64) stop("count must be 1 to 10,000 and length 4 to 64", call. = FALSE)
  if (length(set)^length < count * 1000) stop("these codes are too short for that many: a guess would hit one too often", call. = FALSE)
  out <- character(0)
  seen <- new.env(parent = emptyenv())
  while (length(out) < count) {
    code <- mixer_text(m, set, length)
    if (!is.null(seen[[code]])) next
    assign(code, TRUE, envir = seen)
    if (group > 0) {
      at <- seq(1, length, by = group)
      code <- paste(substring(code, at, pmin(at + group - 1, length)), collapse = "-")
    }
    out <- c(out, paste0(prefix, code))
  }
  out
}
