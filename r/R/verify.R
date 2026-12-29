# Check a QRandom proof without trusting the service that issued it.
#
# A proof records the request, the random bytes it used and where those bytes
# sit in the published stream. Checking it means:
#
# 1. the bytes still match their fingerprint,
# 2. re-running the open mapping code on those bytes gives the same result,
# 3. the block the bytes came from had its fingerprint published before the draw,
# 4. the published block really holds those bytes at the stated place,
# 5. the published fingerprints were timestamped in the Bitcoin blockchain, so the
#    date in step 3 is not only the service's word,
# 6. the batch committed next carries the fingerprint of this batch's lock-in record,
#    so the record cannot be changed or removed without the next one failing to match.
#
# Steps 3 and 4 read public files from the site. Step 4 can be "pending": a block is
# published once the service has finished using it, usually within 20 minutes.
# Steps 5 and 6 can be "waiting"; a waiting step is listed but not counted.

SITE <- "https://www.qrandom.org"
EXPLORER <- "https://mempool.space"
USER_AGENT <- "qrandom-org-r"

RANKS <- c("A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K")
SUITS <- c("S", "H", "D", "C")

# Holds the download function so tests can put a stand-in site in its place.
.state <- new.env(parent = emptyenv())

http_error <- function(code) {
  structure(class = c("qr_http_error", "error", "condition"),
            list(message = paste("the site answered", code), call = NULL, code = code))
}

http_get <- function(url, timeout) {
  h <- curl::new_handle(useragent = USER_AGENT, timeout = timeout, followlocation = TRUE)
  res <- curl::curl_fetch_memory(url, handle = h)
  if (res$status_code >= 400) stop(http_error(res$status_code))
  res$content
}
.state$get <- http_get

get_raw <- function(url, timeout) .state$get(url, timeout)

is_missing <- function(e) inherits(e, "qr_http_error") && e$code %in% c(403, 404)

parse_json <- function(raw) {
  text <- if (is.raw(raw)) rawToChar(raw) else raw
  Encoding(text) <- "UTF-8"
  jsonlite::fromJSON(text, simplifyVector = FALSE)
}

proof_id <- function(id_or_link) {
  s <- sub("/+$", "", trimws(as.character(id_or_link)))
  toupper(sub("^.*/", "", s))
}

qr_proof <- function(id, base_url = "https://www.qrandom.org", timeout = 30) {
  pid <- proof_id(id)
  raw <- tryCatch(get_raw(paste0(sub("/+$", "", base_url), "/api/proof?id=", pid), timeout),
                  qr_http_error = function(e) stop("proof ", pid, ": the site answered ", e$code, call. = FALSE))
  parse_json(raw)
}

when <- function(text) {
  s <- sub("(Z|[+-]00:?00)$", "", as.character(text))
  t <- as.numeric(as.POSIXct(strptime(s, "%Y-%m-%dT%H:%M:%OS", tz = "UTC")))
  if (is.na(t)) stop("not a time: ", text, call. = FALSE)
  t
}

nums <- function(x) as.numeric(unlist(x))

qr_shape <- function(proof) {
  tool <- if (is.null(proof$tool)) "" else proof$tool
  if (!startsWith(tool, "api-")) return(NULL)
  r <- proof$result
  c <- proof$ctx
  what <- substring(tool, 5)
  need <- function(key) {
    v <- c[[key]]
    if (is.null(v)) stop("missing")
    v
  }
  tryCatch({
    if (what == "integers") return(r)
    if (what == "dice") return(list(rolls = r, total = sum(nums(r))))
    if (what == "coin") return(as.list(ifelse(nums(r) != 0, "heads", "tails")))
    if (what %in% c("pick", "shuffle")) {
      items <- need("items")
      at <- nums(r)
      if (!is.null(c$weights)) {
        owner <- rep(seq_along(c$weights), times = nums(c$weights))
        if (!isTRUE(proof$spec$unique)) return(items[owner[at + 1]])
        seen <- unique(owner[at + 1])
        return(items[seen[seq_len(min(need("count"), length(seen)))]])
      }
      if (any(at + 1 > length(items))) stop("out of range")
      return(items[at + 1])
    }
    if (what == "strings") {
      chars <- strsplit(need("chars"), "")[[1]]
      n <- need("length")
      at <- nums(r)
      if (length(at) == 0) return(list())
      return(lapply(seq(1, length(at), by = n), function(k) paste(chars[at[k:min(k + n - 1, length(at))] + 1], collapse = "")))
    }
    if (what == "uuids" && startsWith(as.character(if (is.null(c$format)) "" else c$format), "uuid7")) {
      b <- nums(r)
      if (length(b) == 0) return(list())
      ms <- need("ms")
      return(as.list(sort(vapply(seq(1, length(b), by = 10), function(k) shape_uuid7(b[k:(k + 9)], ms), ""), method = "radix")))
    }
    if (what == "uuids") {
      b <- as.integer(nums(r))
      if (length(b) == 0) return(list())
      return(lapply(seq(1, length(b), by = 16), function(k) {
        u <- b[k:(k + 15)]
        u[7] <- bitwOr(bitwAnd(u[7], 0x0FL), 0x40L)
        u[9] <- bitwOr(bitwAnd(u[9], 0x3FL), 0x80L)
        h <- paste(sprintf("%02x", u), collapse = "")
        paste(substr(h, 1, 8), substr(h, 9, 12), substr(h, 13, 16), substr(h, 17, 20), substr(h, 21, 32), sep = "-")
      }))
    }
    if (what == "decimals") return(as.list(nums(r) / pow10(need("places"))))
    if (what == "bytes") {
      b <- as.raw(nums(r))
      if (identical(if (is.null(c$format)) "hex" else c$format, "hex")) return(raw_to_hex(b))
      return(as.character(openssl::base64_encode(b)))
    }
    if (what == "teams") {
      items <- need("items")
      n <- need("teams")
      at <- nums(r)
      return(list(teams = lapply(seq_len(n), function(t) {
        if (t > length(at)) return(list())
        items[at[seq(t, length(at), by = n)] + 1]
      })))
    }
    if (what == "cards") {
      per <- if (isTRUE(c$jokers)) 54 else 52
      n <- nums(r) %% per
      return(as.list(ifelse(n >= 52, "JOKER", paste0(RANKS[pmin(n, 51) %% 13 + 1], SUITS[pmin(n, 51) %/% 13 + 1]))))
    }
    if (what == "sets") {
      if (!isTRUE(c$sort)) return(r)
      return(lapply(r, function(s) as.list(sort(nums(s)))))
    }
    if (what == "gaussian") return(as.list(shape_gaussian(nums(r), as.numeric(need("mean")), as.numeric(need("sd")), need("places"))))
    if (what == "seed") return(shape_seed(nums(r), need("bits")))
    if (what == "assign") {
      ids <- if (!is.null(c$items)) c$items else as.list(as.numeric(seq_len(need("n"))))
      return(shape_assign(r, ids, unlist(need("arms")), nums(need("ratio")), need("block")))
    }
    NULL
  }, error = function(e) NULL)
}

# Step 5 for one batch: its lock-in record (the raw bytes of the commit file) against the Bitcoin blockchain.
timestamp_check <- function(batch, record, base, timeout, explorer) {
  stamp <- tryCatch(qr_read_timestamp(get_raw(sprintf("%s/data/commit/%s.ots", base, batch), timeout)),
    qr_http_error = function(e) {
      if (is_missing(e)) return(c("waiting", sprintf("Batch %s has no outside timestamp yet. One is requested when a batch is committed.", batch)))
      c("waiting", sprintf("The timestamp proof of batch %s could not be loaded: the site answered %s.", batch, e$code))
    },
    error = function(e) c("waiting", sprintf("The timestamp proof of batch %s could not be read: %s.", batch, conditionMessage(e))))
  if (is.character(stamp)) return(stamp)
  if (!identical(stamp$digest, sha256_hex(record))) {
    return(c("failed", sprintf("The timestamp proof published for batch %s does not start from its lock-in record.", batch)))
  }
  if (length(stamp$bitcoin) == 0) {
    return(c("waiting", sprintf(paste("The lock-in record of batch %s has been sent for an outside timestamp.",
                                      "It reaches the Bitcoin blockchain a few hours after the batch is committed."), batch)))
  }
  height <- stamp$bitcoin[[1]]$height
  root <- stamp$bitcoin[[1]]$root
  block <- tryCatch({
    block_hash <- trimws(rawToChar(get_raw(sprintf("%s/api/block-height/%.0f", explorer, height), min(timeout, 8))))
    if (!grepl("^[0-9a-f]{64}$", block_hash)) stop("no such block")
    b <- parse_json(get_raw(sprintf("%s/api/block/%s", explorer, block_hash), min(timeout, 8)))
    if (!is.list(b) || !is.character(b$merkle_root)) stop("no block header")
    b
  }, error = function(e) conditionMessage(e))
  if (is.character(block)) {
    return(c("waiting", sprintf("The timestamp proof of batch %s ends in Bitcoin block %.0f, but the block explorer (%s) could not be reached to compare it: %s.",
                                batch, height, explorer, block)))
  }
  if (!identical(block$merkle_root, root)) {
    return(c("failed", sprintf("The timestamp proof of batch %s ends in %s, which is not the root in the header of Bitcoin block %.0f (%s).",
                               batch, root, height, block$merkle_root)))
  }
  if (is.numeric(block$timestamp)) {
    at <- format(as.POSIXct(block$timestamp, origin = "1970-01-01", tz = "UTC"), "%Y-%m-%dT%H:%M:%SZ")
    return(c("ok", sprintf("The lock-in record of batch %s is in Bitcoin block %.0f, mined at %s.", batch, height, at)))
  }
  c("ok", sprintf("The lock-in record of batch %s is in Bitcoin block %.0f, whose header carries the value the proof ends in.", batch, height))
}

# The id of the batch committed after this one, NULL when there is none yet. Read from the published day lists.
next_batch <- function(batch, base, timeout) {
  day_list <- function(day) {
    raw <- tryCatch(get_raw(sprintf("%s/data/commit/day/%s.json", base, day), timeout),
                    qr_http_error = function(e) if (is_missing(e)) NULL else stop(e))
    if (is.null(raw)) return(character(0))
    sort(vapply(parse_json(raw)$batches, function(b) b$batch, ""), method = "radix")
  }
  day <- substr(batch, 1, 8)
  here <- day_list(day)
  at <- match(batch, here)
  if (is.na(at)) return(NULL)
  if (at < length(here)) return(here[at + 1])
  recent <- parse_json(get_raw(sprintf("%s/data/commit/recent.json", base), timeout))
  days <- vapply(recent$days, function(d) if (is.null(d$day)) "" else d$day, "")
  later <- sort(days[days > day], method = "radix")
  if (length(later) == 0) return(NULL)
  nxt <- day_list(later[1])
  if (length(nxt) == 0) NULL else nxt[1]
}

# A batch from before the chain: its record must be in the list of earlier records that the first chained batch carries.
sealed_by_list <- function(batch, record, base, timeout) {
  older <- c("waiting", sprintf("Batch %s was committed before lock-in records were chained. It rests on its own timestamp.", batch))
  got <- tryCatch({
    raw <- get_raw(sprintf("%s/data/commit/anchor.json", base), timeout)
    lst <- parse_json(raw)
    if (!is.character(lst$through)) stop("the list does not say which batch it runs through")
    first <- next_batch(lst$through, base, timeout)
    head <- if (is.null(first)) NULL else parse_json(get_raw(sprintf("%s/data/commit/%s.json", base, first), timeout))
    list(raw = raw, lst = lst, first = first, head = head)
  }, qr_http_error = function(e) {
    if (is_missing(e)) return(older)
    c("waiting", sprintf("The list of earlier lock-in records could not be read: the site answered %s.", e$code))
  }, error = function(e) c("waiting", sprintf("The list of earlier lock-in records could not be read: %s.", conditionMessage(e))))
  if (is.character(got)) return(got)
  if (is.null(got$first) || is.null(got$head$anchor)) return(older)
  if (!identical(got$head$anchor$sha256, sha256_hex(got$raw)) || !identical(got$head$prev$batch, got$lst$through)) {
    return(c("failed", sprintf("The list of earlier lock-in records does not match the fingerprint that batch %s, the first in the chain, carries.", got$first)))
  }
  held <- NULL
  for (row in got$lst$files) if (identical(row[[1]], batch)) held <- row[[2]]
  if (identical(held, sha256_hex(record))) {
    return(c("ok", sprintf(paste("Batch %s is older than the chain. Its lock-in record is in the list of the %s earlier records, and batch %s,",
                                 "the first in the chain, carries that list's fingerprint."), batch, format(got$lst$n, scientific = FALSE), got$first)))
  }
  c("failed", sprintf("The list of earlier lock-in records does not hold the fingerprint of batch %s as published now.", batch))
}

# Step 6 for one batch: the next batch's lock-in record must carry this record's SHA-256.
chain_check <- function(batch, record, base, timeout) {
  got <- tryCatch({
    nxt <- next_batch(batch, base, timeout)
    list(nxt = nxt, prev = if (is.null(nxt)) NULL else parse_json(get_raw(sprintf("%s/data/commit/%s.json", base, nxt), timeout))$prev)
  }, error = function(e) c("waiting", sprintf("The batch after %s could not be read to check the link: %s.", batch, conditionMessage(e))))
  if (is.character(got)) return(got)
  if (is.null(got$nxt)) {
    return(c("waiting", sprintf("No later batch has sealed the lock-in record of batch %s yet. The next batch is committed within minutes.", batch)))
  }
  if (is.null(got$prev)) return(sealed_by_list(batch, record, base, timeout))
  if (identical(got$prev$batch, batch) && identical(got$prev$sha256, sha256_hex(record))) {
    return(c("ok", sprintf("The next batch, %s, carries the fingerprint of the lock-in record of batch %s.", got$nxt, batch)))
  }
  c("failed", sprintf("The next batch, %s, does not carry the fingerprint of the lock-in record of batch %s as published now.", got$nxt, batch))
}

new_report <- function(proof_id, checks) {
  states <- vapply(checks, function(c) c$state, "")
  counted <- states[states != "waiting"]
  failed <- any(states == "failed")
  pending <- !failed && any(states == "pending")
  structure(class = "qr_report", list(
    proof_id = proof_id,
    checks = checks,
    ok = length(counted) > 0 && all(counted == "ok"),
    failed = failed,
    pending = pending,
    waiting = any(states == "waiting"),
    state = if (failed) "failed" else if (pending) "pending" else "ok"))
}

format.qr_report <- function(x, ...) {
  c(sprintf("Proof %s: %s", if (is.null(x$proof_id)) "" else x$proof_id, x$state),
    vapply(x$checks, function(c) sprintf("  [%s] %s: %s", c$state, c$name, c$detail), ""))
}

print.qr_report <- function(x, ...) {
  cat(format(x), sep = "\n")
  invisible(x)
}

as.data.frame.qr_report <- function(x, ...) {
  data.frame(name = vapply(x$checks, function(c) c$name, ""),
             state = vapply(x$checks, function(c) c$state, ""),
             detail = vapply(x$checks, function(c) c$detail, ""), stringsAsFactors = FALSE)
}

qr_verify <- function(proof, expect = NULL, timestamp = TRUE, chain = TRUE, base_url = "https://www.qrandom.org", timeout = 30,
                      explorer = "https://mempool.space") {
  base <- sub("/+$", "", base_url)
  if (inherits(proof, "qr_draw")) {
    if (is.null(proof$proof_id)) stop("private bytes have no proof", call. = FALSE)
    if (is.null(expect)) expect <- proof$raw$result
    proof <- proof$proof_id
  }
  if (!is.list(proof)) proof <- qr_proof(proof, base, timeout)
  checks <- list()
  add <- function(name, state, detail) checks[[length(checks) + 1]] <<- list(name = name, state = state, detail = detail)
  pass <- function(name, ok, yes, no) add(name, if (ok) "ok" else "failed", if (ok) yes else no)

  data <- hex_to_raw(proof$bytes_hex)
  pass("bytes", identical(sha256_hex(data), proof$bytes_sha256),
       "The random data matches its fingerprint.", "The random data does not match its fingerprint.")

  if (!identical(proof$engine, ENGINE_VERSION)) {
    add("engine", "failed", sprintf("The proof was made with %s; this library runs %s.", format(proof$engine), ENGINE_VERSION))
  } else {
    again <- tryCatch({
      src <- qr_byte_source(data)
      list(result = qr_engine_run(proof$spec, src), used = src$used)
    }, error = function(e) conditionMessage(e))
    if (is.character(again)) {
      add("rerun", "failed", paste("The draw could not be re-run:", again))
    } else {
      pass("rerun", same(again$result, proof$result) && again$used == length(data),
           "Re-running the draw on the same data gives the same result.",
           "Re-running the draw on the same data gives a different result.")
    }
  }

  if (!is.null(expect)) {
    shaped <- qr_shape(proof)
    if (is.null(shaped)) {
      if (startsWith(as.character(if (is.null(proof$tool)) "" else proof$tool), "api-")) {
        add("result", "failed", "The proof does not carry what is needed to rebuild the API answer (a long list is stored as a fingerprint only).")
      } else {
        pass("result", same(expect, proof$result, loose = TRUE), "The result matches the proof.", "The result differs from the proof.")
      }
    } else {
      pass("result", same(shaped, expect, loose = TRUE),
           "The answer you were given is what the proof produces.", "The answer you were given is not what the proof produces.")
    }
  }

  drawn <- when(proof$time)
  stamped <- list()   # batch -> the raw bytes of its lock-in record, for the timestamp check
  offset <- 0
  for (seg in proof$segments) {
    part <- if (seg$length > 0 && offset + seg$length <= length(data)) data[offset + seq_len(seg$length)] else raw(0)
    offset <- offset + seg$length
    label <- sprintf("block %.0f", seg$seq)
    loaded <- tryCatch({
      raw <- get_raw(sprintf("%s/data/commit/%s.json", base, seg$batch), timeout)
      list(raw = raw, commit = parse_json(raw))
    }, error = function(e) conditionMessage(e))
    if (is.character(loaded)) {
      add("locked in", "failed", sprintf("The published record for %s could not be loaded: %s", label, loaded))
      next
    }
    commit <- loaded$commit
    if (is.null(stamped[[seg$batch]])) stamped[[seg$batch]] <- loaded$raw
    entry <- NULL
    for (b in commit$blocks) if (identical(as.numeric(b$seq), as.numeric(seg$seq))) { entry <- b; break }
    locked <- !is.null(entry) && identical(entry$sha256, seg$block_sha256) && isTRUE(tryCatch(when(commit$time) <= drawn, error = function(e) FALSE))
    pass("locked in", locked,
         sprintf("The fingerprint of %s was published at %s, before the draw at %s.", label, format(commit$time), proof$time),
         sprintf("The fingerprint of %s does not match the published one, or was published after the draw.", label))
    block <- tryCatch(get_raw(sprintf("%s/data/blocks/%010.0f.bin", base, seg$seq), timeout),
      qr_http_error = function(e) {
        if (is_missing(e)) {
          add("public data", "pending", sprintf("The data of %s is not public yet. It is published once it is used up, usually within 20 minutes.", label))
        } else {
          add("public data", "failed", sprintf("The data of %s could not be loaded: %s", label, conditionMessage(e)))
        }
        NULL
      },
      error = function(e) {
        add("public data", "failed", sprintf("The data of %s could not be loaded: %s", label, conditionMessage(e)))
        NULL
      })
    if (is.null(block)) next
    match <- identical(sha256_hex(block), seg$block_sha256) && seg$offset + seg$length <= length(block) &&
      identical(block[seg$offset + seq_len(seg$length)], part)
    pass("public data", match,
         sprintf("The published %s holds these bytes at offset %.0f.", label, seg$offset),
         sprintf("The published %s does not hold these bytes at the stated place.", label))
  }
  if (offset != length(data)) add("segments", "failed", "The proof's segments do not account for all of its bytes.")
  if (isTRUE(timestamp)) {
    for (batch in names(stamped)) {
      res <- timestamp_check(batch, stamped[[batch]], base, timeout, sub("/+$", "", explorer))
      add("timestamp", res[1], res[2])
    }
  }
  if (isTRUE(chain)) {
    for (batch in names(stamped)) {
      res <- chain_check(batch, stamped[[batch]], base, timeout)
      add("chain", res[1], res[2])
    }
  }
  new_report(proof$id, checks)
}
