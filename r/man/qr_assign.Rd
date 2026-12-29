\name{qr_assign}
\alias{qr_assign}
\title{Random assignment to study arms}
\description{
Allocates participants to study arms in permuted blocks and by ratio, with a
public proof of the allocation.
}
\usage{
qr_assign(items = NULL, n = NULL, arms = NULL, ratio = NULL, block = NULL,
          client = qr_client())
}
\arguments{
\item{items}{The participants, as a character vector. Give this or \code{n}.}
\item{n}{Number the participants 1 to \code{n}.}
\item{arms}{Names of the arms. The default is Treatment and Control.}
\item{ratio}{The allocation ratio, one number per arm: \code{c(2, 1)} or \code{"2:1"}.}
\item{block}{The block size, a multiple of the ratio numbers added up. Left
  \code{NULL}: one block for everyone.}
\item{client}{A client made by \code{\link{qr_client}}.}
}
\value{
A \code{qr_draw} (see \code{\link{qr_integers}}). Its \code{result} is a list
with \code{assignments}, a data frame with the columns \code{participant} and
\code{arm}, and \code{counts}, how many were placed in each arm.
}
\examples{
\dontrun{
a <- qr_assign(n = 60, arms = c("Drug", "Placebo"), ratio = c(2, 1), block = 6)
head(a$result$assignments)
a$result$counts
a$proof_url
}
}
