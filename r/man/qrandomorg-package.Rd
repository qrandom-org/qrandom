\name{qrandomorg-package}
\alias{qrandomorg-package}
\alias{qrandomorg}
\docType{package}
\title{Quantum random numbers with proofs anyone can check}
\description{
Official client for QRandom (\url{https://www.qrandom.org}): random numbers,
samples, shuffles, seeds and study allocations drawn from a quantum random
number generator.

Every result comes with a \emph{proof}: a public record of the request and the
random bytes it used. \code{\link{qr_verify}} checks a proof on your own
machine, without trusting the service that issued it, and needs no API key.
}
\details{
Drawing needs a free key from \url{https://www.qrandom.org/account/} (API keys
tab). Put it in the \code{QRANDOM_KEY} environment variable, or pass it to
\code{\link{qr_client}}. A key allows 1,000 requests a day.

For research: \code{\link{qr_set_seed}} seeds R's random number generator from
a draw you can cite, \code{\link{qr_assign}} allocates participants to study
arms in permuted blocks, and \code{\link{qr_pick}} draws a simple random sample
from a list.
}
\seealso{\code{\link{qr_verify}}, \code{\link{qr_integers}}, \code{\link{qr_seed}}, \code{\link{qr_assign}}}
\keyword{package}
