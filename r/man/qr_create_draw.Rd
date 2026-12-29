\name{qr_create_draw}
\alias{qr_create_draw}
\alias{qr_get_draw}
\alias{qr_draws}
\alias{qr_delete_draw}
\alias{qr_replace_winner}
\alias{qr_list_draw}
\title{Announced draws: a public page, entries locked, run at a set time}
\description{
For a giveaway or raffle, an announced draw gives you a public page instead of
a single result. The entry list is locked and fingerprinted the moment the
draw is made, the page counts down, the draw runs by itself at its time, and
anyone with the link can check every step.
}
\usage{
qr_create_draw(title, entries, winners = 1, backups = 0, draw_at = NULL,
               prizes = NULL, mix = NULL, show = TRUE, tickets = FALSE,
               once = FALSE, listed = FALSE, client = qr_client())
qr_get_draw(id, client = qr_client())
qr_draws(client = qr_client())
qr_delete_draw(id, client = qr_client())
qr_replace_winner(id, place = 1, reason, client = qr_client())
qr_list_draw(id, client = qr_client())
}
\arguments{
\item{title}{The title of the draw's public page.}
\item{entries}{The entry list, as a character vector.}
\item{winners, backups}{How many winners to draw, and how many backups to stand in when a winner is replaced.}
\item{draw_at}{When to draw: a date-time or ISO 8601 text, in UTC unless it
  carries an offset. Left \code{NULL}, the draw runs now.}
\item{prizes}{A prize per winner, in order.}
\item{mix}{Mix in a public random value that does not exist yet (drand). On by
  default for a draw set at least two minutes ahead; then not even QRandom can
  know the result early.}
\item{show}{\code{FALSE} keeps the entry list off the public page; winners are always shown.}
\item{tickets}{\code{TRUE} reads \code{"Ann*3"} as three tickets for Ann.}
\item{once}{\code{TRUE} means nobody wins twice.}
\item{listed}{\code{TRUE} puts the draw on the public draws page. This cannot
  be undone. Left \code{FALSE}, only people with the link find it.}
\item{id}{The id or link of a draw.}
\item{place}{Which winner to replace; 1 is the first.}
\item{reason}{Required, 3 to 140 characters, such as "Did not claim the prize
  in time". The draw's page keeps the first result, struck through, with the
  time and your reason.}
\item{client}{A client made by \code{\link{qr_client}}.}
}
\value{
The draw as a list: id, url, status, winners (once drawn), backups, proof and
more. \code{qr_draws} returns a list of your draws, newest first.
}
\details{
A deleted draw keeps its page, with a note in place of the result. A draw's
page says when the same entries were used in another draw, and how many draws
the host has made, cancelled and deleted. An account can set up 20 draws and
entry forms a day through the API.
}
\seealso{\code{\link{qr_create_form}}}
\examples{
\dontrun{
d <- qr_create_draw("Spring giveaway", c("Ann Lee", "Ben Ortiz", "Cara Singh"),
                    winners = 1, backups = 1, draw_at = "2027-01-15T18:00:00Z")
d$url    # the page to share with entrants
}
}
