\name{qr_password}
\alias{qr_password}
\alias{qr_token}
\alias{qr_secret_key}
\alias{qr_codes}
\alias{qr_private_bytes}
\title{Secrets built on your own machine}
\description{
Passwords, tokens, framework keys and voucher codes. Nothing made here is sent
anywhere. One call fetches private quantum bytes (no proof, nothing kept),
they are mixed with randomness from your own operating system, and the secret
is built locally from the mix. Neither source alone decides the result.
}
\usage{
qr_password(length = 20, lower = TRUE, upper = TRUE, digits = TRUE,
            symbols = TRUE, exclude = "", client = qr_client())
qr_token(nbytes = 32, format = "hex", prefix = "", client = qr_client())
qr_secret_key(kind = "django", client = qr_client())
qr_codes(count = 10, length = 12, group = 4, chars = "safe", prefix = "",
         client = qr_client())
qr_private_bytes(count = 32, format = "hex", client = qr_client())
}
\arguments{
\item{length}{The length of the password, or of each code without its dashes.}
\item{lower, upper, digits, symbols}{Switch a kind of character on or off. A
  password holds at least one of every kind switched on.}
\item{exclude}{Characters to leave out, such as \code{"l1O0"}.}
\item{nbytes}{How many random bytes the token holds, 16 to 1,024.}
\item{format}{For \code{qr_token}: \code{"hex"}, \code{"base64url"} or
  \code{"base62"}. For \code{qr_private_bytes}: \code{"hex"} or \code{"base64"}.}
\item{prefix}{Text put in front, such as \code{"sk_"}.}
\item{kind}{The framework: django, flask, rails, laravel, symfony, express,
  nextauth, jwt256, jwt384 or jwt512.}
\item{count}{How many codes, or how many bytes.}
\item{group}{The group size between dashes; 0 writes codes without dashes.}
\item{chars}{\code{"safe"} (no look-alikes), \code{"alnum"}, \code{"letters"},
  \code{"digits"}, or your own characters.}
\item{client}{A client made by \code{\link{qr_client}}.}
}
\value{
\code{qr_password}, \code{qr_token} and \code{qr_secret_key} return one string
and \code{qr_codes} a character vector with no two codes the same.
\code{qr_private_bytes} returns a \code{qr_draw} with no proof.
}
\details{
Each helper makes one API request. \code{qr_private_bytes} gives bytes that
are never stored and never published; mix them with randomness from your own
machine before using them as a key.
}
\examples{
\dontrun{
qr_password(24, symbols = FALSE)
qr_token(prefix = "sk_", format = "base62")
qr_codes(5)
}
}
