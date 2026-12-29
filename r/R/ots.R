# Reads an OpenTimestamps proof file.
#
# A proof is a chain of small steps (add bytes in front, add bytes behind, hash) that
# starts at a file's SHA-256 fingerprint. A finished proof ends in "Bitcoin block
# <height>": the value reached at that point is the Merkle root that the block's own
# header carries. A proof that has not reached Bitcoin yet ends in the address of a
# calendar server instead.

OTS_HEAD <- hex_to_raw("004f70656e54696d657374616d7073000050726f6f6600bf89e2e884e892940108")
OTS_BITCOIN <- hex_to_raw("0588960d73d71901")
OTS_PENDING <- hex_to_raw("83dfe30d2ef90c8e")

# Returns list(n, i): the number read and the position after it. Positions count from 1.
ots_varuint <- function(b, i) {
  n <- 0
  shift <- 0
  repeat {
    if (i > length(b)) stop("the timestamp proof is cut short", call. = FALSE)
    c <- as.integer(b[i])
    i <- i + 1
    n <- n + bitwAnd(c, 0x7FL) * 2^shift
    shift <- shift + 7
    if (bitwAnd(c, 0x80L) == 0L) return(list(n = n, i = i))
  }
}

ots_varbytes <- function(b, i) {
  v <- ots_varuint(b, i)
  if (v$n > 4096 || v$i - 1 + v$n > length(b)) stop("the timestamp proof has a bad length", call. = FALSE)
  list(bytes = b[v$i - 1 + seq_len(v$n)], i = v$i + v$n)
}

qr_read_timestamp <- function(data) {
  b <- if (is.character(data)) hex_to_raw(data) else as.raw(data)
  nh <- length(OTS_HEAD)
  if (length(b) < nh + 33 || !identical(b[seq_len(nh)], OTS_HEAD)) {
    stop("not an OpenTimestamps proof of a SHA-256 fingerprint", call. = FALSE)
  }
  digest <- b[nh + 1:32]
  out <- new.env(parent = emptyenv())
  out$bitcoin <- list()
  out$pending <- character(0)

  node <- function(msg, i, depth) {
    if (depth > 64) stop("the timestamp proof is nested too deeply", call. = FALSE)
    repeat {
      if (i > length(b)) stop("the timestamp proof is cut short", call. = FALSE)
      op <- as.integer(b[i])
      i <- i + 1
      if (op == 0xFF) {
        i <- node(msg, i, depth + 1)
      } else if (op == 0x00) {
        if (i + 7 > length(b)) stop("the timestamp proof is cut short", call. = FALSE)
        tag <- b[i + 0:7]
        payload <- ots_varbytes(b, i + 8)
        if (identical(tag, OTS_BITCOIN)) {
          out$bitcoin[[length(out$bitcoin) + 1]] <- list(height = ots_varuint(payload$bytes, 1)$n, root = raw_to_hex(rev(msg)))
        } else if (identical(tag, OTS_PENDING)) {
          url <- tryCatch(rawToChar(ots_varbytes(payload$bytes, 1)$bytes), error = function(e) NA_character_)
          if (!is.na(url) && validUTF8(url)) out$pending <- c(out$pending, url)
        }
        return(payload$i)
      } else if (op == 0x08) {
        msg <- as.raw(unclass(openssl::sha256(msg)))
      } else if (op == 0xF0 || op == 0xF1) {
        arg <- ots_varbytes(b, i)
        i <- arg$i
        msg <- if (op == 0xF0) c(msg, arg$bytes) else c(arg$bytes, msg)
      } else {
        stop("the timestamp proof uses a step this library does not know", call. = FALSE)
      }
    }
  }

  if (node(digest, nh + 33, 0) != length(b) + 1) stop("the timestamp proof has extra bytes at the end", call. = FALSE)
  heights <- vapply(out$bitcoin, function(x) x$height, numeric(1))
  list(digest = raw_to_hex(digest), bitcoin = out$bitcoin[order(heights)], pending = out$pending)
}
