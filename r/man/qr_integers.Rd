\name{qr_integers}
\alias{qr_integers}
\alias{qr_dice}
\alias{qr_coin}
\alias{qr_pick}
\alias{qr_shuffle}
\alias{qr_strings}
\alias{qr_uuids}
\alias{qr_decimals}
\alias{qr_bytes}
\alias{qr_teams}
\alias{qr_cards}
\alias{qr_sets}
\alias{qr_gaussian}
\title{Draw quantum random values, each with a public proof}
\description{
Each function makes one request and returns a draw: the values, when they were
drawn and the link to a public proof that anyone can check.
}
\usage{
qr_integers(min, max, count = 1, unique = FALSE, client = qr_client())
qr_dice(roll = "1d6", client = qr_client())
qr_coin(count = 1, client = qr_client())
qr_pick(items, count = 1, unique = TRUE, client = qr_client())
qr_shuffle(items, client = qr_client())
qr_strings(length = 16, count = 1, chars = NULL, digits = TRUE, upper = TRUE,
           lower = TRUE, client = qr_client())
qr_uuids(count = 1, version = 4, client = qr_client())
qr_decimals(count = 1, places = 6, client = qr_client())
qr_bytes(count = 32, format = "hex", client = qr_client())
qr_teams(items, teams = NULL, size = NULL, client = qr_client())
qr_cards(count = 1, decks = 1, jokers = FALSE, client = qr_client())
qr_sets(min, max, pick, sets = 1, sort = FALSE, client = qr_client())
qr_gaussian(count = 1, mean = 0, sd = 1, places = 6, client = qr_client())
}
\arguments{
\item{min, max}{The range, both ends included.}
\item{count}{How many values to draw.}
\item{unique}{\code{TRUE} means no repeats: a sample without replacement.}
\item{client}{A client made by \code{\link{qr_client}}.}
\item{roll}{Dice in the usual notation, such as \code{"2d6"} or \code{"1d20+2d6"}.}
\item{items}{A character vector to pick from, shuffle or split. Write
  \code{"Ann*3"} to give an entry three chances in \code{qr_pick}.}
\item{length}{The length of each string.}
\item{chars}{Your own character set for \code{qr_strings}. Left \code{NULL},
  the built-in sets are used.}
\item{digits, upper, lower}{Switch the built-in character sets on and off.}
\item{version}{4, or 7 for time-ordered UUIDs (RFC 9562), sorted.}
\item{places}{Decimal places.}
\item{format}{\code{"hex"} or \code{"base64"}.}
\item{teams, size}{Give either how many teams, or how many people per team.}
\item{decks}{How many decks the cards are dealt from.}
\item{jokers}{\code{TRUE} adds two jokers to each deck.}
\item{pick}{How many numbers in each set.}
\item{sets}{How many sets.}
\item{sort}{\code{TRUE} sorts each set.}
\item{mean, sd}{The mean and standard deviation of the normal distribution.}
}
\value{
An object of class \code{qr_draw}, a list with
\item{result}{The values. A flat answer is a vector; \code{qr_dice} gives a
  list with \code{rolls} and \code{total}, \code{qr_teams} a list of teams and
  \code{qr_sets} a list of vectors.}
\item{source}{\code{"quantum"} when the bytes came from the quantum device.}
\item{time}{When the draw ran (UTC, ISO 8601).}
\item{proof_id, proof_url}{The id of the public proof and a page anyone can open to check it.}
\item{raw}{The whole answer as the API sent it.}
}
\details{
These results are public: each gets a proof, and the bytes behind it are
published later. \code{qr_bytes} is therefore not for secrets; see
\code{\link{qr_private_bytes}}.

\code{qr_decimals} draws numbers from 0 up to, but not including, 1.
\code{qr_cards} deals without replacement and writes cards like \code{"QH"}
and \code{"10S"}.
}
\seealso{\code{\link{qr_verify}} to check a draw, \code{\link{qr_seed}}, \code{\link{qr_assign}}}
\examples{
\dontrun{
d <- qr_integers(1, 100, count = 5)
d$result
d$proof_url
qr_verify(d)

# a simple random sample of 3 from a list
qr_pick(c("Ann", "Ben", "Cara", "Dev", "Eli"), count = 3)$result
}
}
