# Client for the QRandom developer API. Documentation: https://www.qrandom.org/developers/

qr_client <- function(api_key = Sys.getenv("QRANDOM_KEY"), base_url = "https://www.qrandom.org", timeout = 30) {
  client <- new.env(parent = emptyenv())
  client$api_key <- if (is.null(api_key)) "" else api_key
  client$base_url <- sub("/+$", "", base_url)
  client$timeout <- timeout
  client$limit <- NA_integer_
  client$remaining <- NA_integer_
  class(client) <- "qr_client"
  client
}

print.qr_client <- function(x, ...) {
  cat("QRandom client for ", x$base_url, if (nzchar(x$api_key)) " (key set)" else " (no key)", "\n", sep = "")
  if (!is.na(x$limit)) cat("Requests left today: ", x$remaining, " of ", x$limit, "\n", sep = "")
  invisible(x)
}

api_error <- function(status, message) {
  structure(class = c("qr_error", "error", "condition"), list(message = message, call = NULL, status = status))
}

# ---- transport

send <- function(client, method, url, body = NULL) {
  if (!nzchar(client$api_key)) stop(api_error(0, "no API key: pass api_key to qr_client() or set QRANDOM_KEY"))
  h <- curl::new_handle(useragent = USER_AGENT, timeout = client$timeout, customrequest = method)
  headers <- list("x-api-key" = client$api_key, accept = "application/json")
  if (!is.null(body)) {
    data <- charToRaw(enc2utf8(as.character(jsonlite::toJSON(body, auto_unbox = TRUE, digits = NA))))
    headers[["content-type"]] <- "application/json"
    headers[["x-amz-content-sha256"]] <- sha256_hex(data)   # the site's CDN only passes a body that carries its fingerprint
    curl::handle_setopt(h, postfields = data, postfieldsize = length(data))
  }
  do.call(curl::handle_setheaders, c(list(h), headers))
  res <- tryCatch(curl::curl_fetch_memory(url, handle = h),
                  error = function(e) stop(api_error(0, paste("could not reach the API:", conditionMessage(e)))))
  got <- curl::parse_headers_list(res$headers)
  for (field in c("limit", "remaining")) {
    v <- got[[paste0("x-ratelimit-", field)]]
    if (!is.null(v) && grepl("^[0-9]+$", v)) assign(field, as.integer(v), envir = client)
  }
  answer <- tryCatch(parse_json(res$content), error = function(e) NULL)
  if (res$status_code >= 400) {
    message <- if (is.list(answer) && is.character(answer$error) && nzchar(answer$error)) answer$error else paste("the API answered", res$status_code)
    stop(api_error(res$status_code, message))
  }
  if (is.null(answer)) stop(api_error(res$status_code, "the API answer could not be read"))
  answer
}

api_get <- function(client, what, params = list()) {
  params <- params[!vapply(params, is.null, TRUE)]
  url <- sprintf("%s/api/v1/%s", client$base_url, what)
  if (length(params) > 0) {
    text <- vapply(params, function(v) {
      if (is.logical(v)) return(if (v) "true" else "false")
      if (is.numeric(v)) return(format(v, scientific = FALSE, digits = 15, trim = TRUE))
      as.character(v)
    }, "")
    url <- paste0(url, "?", paste0(names(params), "=", vapply(enc2utf8(text), curl::curl_escape, ""), collapse = "&"))
  }
  send(client, "GET", url)
}

# A decoded answer in the form R users expect: a list of plain values becomes a vector.
simplify <- function(x) {
  if (!is.list(x)) return(x)
  if (length(x) == 0) return(x)
  if (is.null(names(x)) && all(vapply(x, function(e) is.atomic(e) && length(e) == 1, TRUE))) {
    kinds <- unique(vapply(x, function(e) if (is.numeric(e)) "numeric" else class(e)[1], ""))
    if (length(kinds) == 1) return(unlist(x))
  }
  lapply(x, simplify)
}

new_draw <- function(data, what) {
  result <- simplify(data$result)
  if (what == "assign" && is.list(data$result$assignments)) {
    pairs <- data$result$assignments
    who <- lapply(pairs, function(p) p[[1]])
    result <- list(
      assignments = data.frame(participant = if (all(vapply(who, is.numeric, TRUE))) as.numeric(unlist(who)) else as.character(unlist(who)),
                               arm = vapply(pairs, function(p) p[[2]], ""), stringsAsFactors = FALSE),
      counts = unlist(data$result$counts))
  }
  structure(class = "qr_draw", list(
    result = result,
    source = data$source,
    time = data$time,
    proof_id = data$proof$id,
    proof_url = data$proof$url,
    private = isTRUE(data$private),
    raw = data))
}

print.qr_draw <- function(x, ...) {
  print(x$result)
  if (!is.null(x$proof_url)) cat("Proof: ", x$proof_url, "\n", sep = "")
  invisible(x)
}

draw <- function(client, what, ...) new_draw(api_get(client, what, list(...)), what)

# the line break form is the one that lets entries hold commas and bars
items_text <- function(items) {
  items <- trimws(as.character(unlist(items)))
  if (length(items) == 0 || any(!nzchar(items)) || any(grepl("\n", items, fixed = TRUE))) {
    stop("items must be non-empty text without line breaks", call. = FALSE)
  }
  paste0(paste(items, collapse = "\n"), "\n")
}

iso <- function(t) {
  if (inherits(t, "POSIXt")) return(format(as.POSIXct(t), "%Y-%m-%dT%H:%M:%SZ", tz = "UTC"))
  if (inherits(t, "Date")) return(format(t, "%Y-%m-%dT00:00:00Z"))
  as.character(t)
}

last_part <- function(id) curl::curl_escape(sub("^.*/", "", sub("/+$", "", trimws(as.character(id)))))

one_id <- function(value) {
  s <- sub("/+$", "", trimws(as.character(value)))
  if (grepl("f=", s, fixed = TRUE)) return(curl::curl_escape(sub("^.*f=", "", s)))
  curl::curl_escape(sub("#.*$", "", sub("^.*/", "", s)))
}

# ---- draws with a proof

qr_integers <- function(min, max, count = 1, unique = FALSE, client = qr_client()) {
  draw(client, "integers", min = min, max = max, count = count, unique = unique)
}

qr_dice <- function(roll = "1d6", client = qr_client()) draw(client, "dice", roll = roll)

qr_coin <- function(count = 1, client = qr_client()) draw(client, "coin", count = count)

qr_pick <- function(items, count = 1, unique = TRUE, client = qr_client()) {
  draw(client, "pick", items = items_text(items), count = count, unique = unique)
}

qr_shuffle <- function(items, client = qr_client()) draw(client, "shuffle", items = items_text(items))

qr_strings <- function(length = 16, count = 1, chars = NULL, digits = TRUE, upper = TRUE, lower = TRUE, client = qr_client()) {
  if (!is.null(chars) && nzchar(chars)) return(draw(client, "strings", length = length, count = count, chars = chars))
  draw(client, "strings", length = length, count = count, digits = digits, upper = upper, lower = lower)
}

qr_uuids <- function(count = 1, version = 4, client = qr_client()) draw(client, "uuids", count = count, version = version)

qr_decimals <- function(count = 1, places = 6, client = qr_client()) draw(client, "decimals", count = count, places = places)

qr_bytes <- function(count = 32, format = "hex", client = qr_client()) draw(client, "bytes", count = count, format = format)

qr_teams <- function(items, teams = NULL, size = NULL, client = qr_client()) {
  draw(client, "teams", items = items_text(items), teams = teams, size = size)
}

qr_cards <- function(count = 1, decks = 1, jokers = FALSE, client = qr_client()) {
  draw(client, "cards", count = count, decks = decks, jokers = jokers)
}

qr_sets <- function(min, max, pick, sets = 1, sort = FALSE, client = qr_client()) {
  draw(client, "sets", min = min, max = max, pick = pick, sets = sets, sort = sort)
}

qr_gaussian <- function(count = 1, mean = 0, sd = 1, places = 6, client = qr_client()) {
  draw(client, "gaussian", count = count, mean = mean, sd = sd, places = places)
}

qr_seed <- function(bits = 31, client = qr_client()) draw(client, "seed", bits = bits)

qr_set_seed <- function(client = qr_client()) {
  d <- qr_seed(31, client = client)
  set.seed(as.integer(d$result$seed))
  message("Seed ", d$result$seed, " set. Proof to cite: ", d$proof_url)
  invisible(d)
}

qr_assign <- function(items = NULL, n = NULL, arms = NULL, ratio = NULL, block = NULL, client = qr_client()) {
  if (is.numeric(ratio)) ratio <- paste(as.integer(ratio), collapse = ":")
  draw(client, "assign", items = if (is.null(items)) NULL else items_text(items), n = n,
       arms = if (is.null(arms)) NULL else items_text(arms), ratio = ratio, block = block)
}

# ---- announced draws: a public page, entries locked, run at a set time

qr_create_draw <- function(title, entries, winners = 1, backups = 0, draw_at = NULL, prizes = NULL, mix = NULL,
                           show = TRUE, tickets = FALSE, once = FALSE, listed = FALSE, client = qr_client()) {
  body <- list(title = title, entries = as.list(as.character(entries)), winners = winners, backups = backups, show = isTRUE(show))
  if (!is.null(draw_at)) body$draw_at <- iso(draw_at)
  if (length(prizes) > 0) body$prizes <- as.list(as.character(prizes))
  if (!is.null(mix)) body$mix <- isTRUE(mix)
  if (isTRUE(tickets)) body$tickets <- TRUE
  if (isTRUE(once)) body$once <- TRUE
  if (isTRUE(listed)) body$listed <- TRUE
  send(client, "POST", sprintf("%s/api/v1/draws", client$base_url), body)
}

qr_get_draw <- function(id, client = qr_client()) send(client, "GET", sprintf("%s/api/v1/draws/%s", client$base_url, last_part(id)))

qr_draws <- function(client = qr_client()) send(client, "GET", sprintf("%s/api/v1/draws", client$base_url))$draws

qr_delete_draw <- function(id, client = qr_client()) send(client, "DELETE", sprintf("%s/api/v1/draws/%s", client$base_url, last_part(id)))

qr_replace_winner <- function(id, place = 1, reason, client = qr_client()) {
  if (missing(reason) || is.null(reason) || !nzchar(trimws(as.character(reason)))) {
    stop("qr_replace_winner() needs a reason of 3 to 140 characters; the draw's page shows it", call. = FALSE)
  }
  send(client, "POST", sprintf("%s/api/v1/draws/%s/replace-winner", client$base_url, one_id(id)),
       list(place = as.integer(place), reason = as.character(reason)))
}

qr_list_draw <- function(id, client = qr_client()) {
  send(client, "POST", sprintf("%s/api/v1/draws/%s/list", client$base_url, one_id(id)), structure(list(), names = character(0)))
}

# ---- entry forms: people add themselves from a link or a QR code until the closing time

qr_create_form <- function(title, closes_at, winners = 1, backups = 0, draw_at = NULL, label = NULL, prizes = NULL, mix = NULL,
                           show = TRUE, listed = FALSE, confirm_email = FALSE, client = qr_client()) {
  body <- list(title = title, closes_at = iso(closes_at), winners = as.integer(winners), backups = as.integer(backups), show = isTRUE(show))
  if (!is.null(draw_at)) body$draw_at <- iso(draw_at)
  if (!is.null(label) && nzchar(label)) body$label <- as.character(label)
  if (length(prizes) > 0) body$prizes <- as.list(as.character(prizes))
  if (!is.null(mix)) body$mix <- isTRUE(mix)
  if (isTRUE(listed)) body$listed <- TRUE
  if (isTRUE(confirm_email)) body$confirm_email <- TRUE
  send(client, "POST", sprintf("%s/api/v1/forms", client$base_url), body)
}

qr_get_form <- function(id, client = qr_client()) send(client, "GET", sprintf("%s/api/v1/forms/%s", client$base_url, one_id(id)))

qr_forms <- function(client = qr_client()) send(client, "GET", sprintf("%s/api/v1/forms", client$base_url))$forms

qr_cancel_form <- function(id, client = qr_client()) send(client, "DELETE", sprintf("%s/api/v1/forms/%s", client$base_url, one_id(id)))

qr_remove_entry <- function(id, key, client = qr_client()) {
  send(client, "DELETE", sprintf("%s/api/v1/forms/%s/entries/%s", client$base_url, one_id(id), curl::curl_escape(as.character(key))))
}

# ---- secrets, built on this machine (see local.R). Nothing made here is sent anywhere.

mixer_for <- function(client) new_mixer(hex_to_raw(qr_private_bytes(64, client = client)$result))

qr_password <- function(length = 20, lower = TRUE, upper = TRUE, digits = TRUE, symbols = TRUE, exclude = "", client = qr_client()) {
  build_password(mixer_for(client), length, lower, upper, digits, symbols, exclude)
}

qr_token <- function(nbytes = 32, format = "hex", prefix = "", client = qr_client()) {
  build_token(mixer_for(client), nbytes, format, prefix)
}

qr_secret_key <- function(kind = "django", client = qr_client()) build_secret_key(mixer_for(client), kind)

qr_codes <- function(count = 10, length = 12, group = 4, chars = "safe", prefix = "", client = qr_client()) {
  build_codes(mixer_for(client), count, length, group, chars, prefix)
}

# ---- no proof

qr_private_bytes <- function(count = 32, format = "hex", client = qr_client()) {
  draw(client, "private-bytes", count = count, format = format)
}

qr_usage <- function(client = qr_client()) api_get(client, "usage")
