\name{qr_seed}
\alias{qr_seed}
\alias{qr_set_seed}
\title{A seed for a random number generator, with a proof to cite}
\description{
\code{qr_seed} draws one seed. \code{qr_set_seed} draws a 31-bit seed, passes
it to \code{\link{set.seed}} and tells you the proof link, so an analysis can
state where its seed came from.
}
\usage{
qr_seed(bits = 31, client = qr_client())
qr_set_seed(client = qr_client())
}
\arguments{
\item{bits}{The size of the seed. \code{\link{set.seed}} takes 31 bits.}
\item{client}{A client made by \code{\link{qr_client}}.}
}
\value{
A \code{qr_draw} (see \code{\link{qr_integers}}). Its \code{result} is a list
with the seed as decimal text (\code{seed}), as hex (\code{hex}) and its size
(\code{bits}). \code{qr_set_seed} returns it invisibly.
}
\examples{
\dontrun{
s <- qr_set_seed()
s$result$seed    # write this and s$proof_url in your methods section
}
}
