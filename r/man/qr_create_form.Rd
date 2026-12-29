\name{qr_create_form}
\alias{qr_create_form}
\alias{qr_get_form}
\alias{qr_forms}
\alias{qr_cancel_form}
\alias{qr_remove_entry}
\title{Entry forms: people add themselves until the closing time}
\description{
An entry form lets people add themselves from a link or a QR code. It shuts by
itself at the closing time, and its entries, in the order they arrived, become
the locked list of an announced draw.
}
\usage{
qr_create_form(title, closes_at, winners = 1, backups = 0, draw_at = NULL,
               label = NULL, prizes = NULL, mix = NULL, show = TRUE,
               listed = FALSE, confirm_email = FALSE, client = qr_client())
qr_get_form(id, client = qr_client())
qr_forms(client = qr_client())
qr_cancel_form(id, client = qr_client())
qr_remove_entry(id, key, client = qr_client())
}
\arguments{
\item{title}{The title of the form's public page.}
\item{closes_at}{When entries close: a date-time or ISO 8601 text, a few
  minutes to three months ahead.}
\item{winners, backups}{How many winners to draw, and how many backups.}
\item{draw_at}{When the draw runs: the closing time itself, or one minute to
  30 days after it. Left \code{NULL}, ten minutes after.}
\item{label}{The words above the entry box, such as "Your name".}
\item{prizes}{A prize per winner, in order.}
\item{mix}{\code{FALSE} turns off mixing in a public random value (on by
  default when the draw is at least a minute after closing).}
\item{show}{\code{FALSE} keeps the entry list off the public pages.}
\item{listed}{\code{TRUE} puts the draw on the public draws page.}
\item{confirm_email}{\code{TRUE} asks each entrant for an email address and
  sends it a code to finish the entry; an address enters once. Addresses are
  never public. After the draw, \code{\link{qr_get_draw}} gives you
  \code{winner_emails} and \code{backup_emails}.}
\item{id}{The id or link of a form.}
\item{key}{The key \code{qr_get_form} gives for an entry.}
\item{client}{A client made by \code{\link{qr_client}}.}
}
\value{
The form as a list: id, url (the page people enter on), pictures (qr, wide,
tall), status and more. \code{qr_forms} returns a list of your forms, newest
first.
}
\details{
Nothing in the API adds or edits an entry: entrants add themselves, and you
can only remove one (\code{qr_remove_entry}). Each entrant gets a receipt
whose link later says what became of the entry.

\code{qr_cancel_form} cancels an open form: its entries are deleted and no
draw runs. On a closed form it removes the form from your list.
}
\seealso{\code{\link{qr_create_draw}}}
\examples{
\dontrun{
f <- qr_create_form("Spring fair raffle", closes_at = Sys.time() + 7 * 86400, winners = 2)
f$url              # where people enter
f$pictures$tall    # a picture with the QR code, to post or print
}
}
