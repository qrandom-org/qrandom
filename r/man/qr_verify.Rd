\name{qr_verify}
\alias{qr_verify}
\alias{qr_proof}
\alias{qr_shape}
\title{Check a proof without trusting the service that issued it}
\description{
\code{qr_verify} checks a QRandom proof on your own machine. It needs no API
key. \code{qr_proof} downloads a proof record, and \code{qr_shape} rebuilds the
API's answer from one.
}
\usage{
qr_verify(proof, expect = NULL, timestamp = TRUE, chain = TRUE,
          base_url = "https://www.qrandom.org", timeout = 30,
          explorer = "https://mempool.space")
qr_proof(id, base_url = "https://www.qrandom.org", timeout = 30)
qr_shape(proof)
}
\arguments{
\item{proof}{A proof id, a proof link, a draw returned by this package, or the
  proof record itself (a list from \code{qr_proof}).}
\item{expect}{The result you were given by the API. When set, one more check
  confirms that it is what the proof produces. A draw passed as \code{proof}
  sets this by itself.}
\item{timestamp}{\code{FALSE} skips the Bitcoin timestamp check, the only one
  that contacts a server other than the site.}
\item{chain}{\code{FALSE} skips the check that the next batch carries this
  batch's fingerprint.}
\item{base_url}{The site to read from. Only change it for testing.}
\item{timeout}{Seconds to wait for each download.}
\item{explorer}{The block explorer the timestamp check asks (an Esplora-style API).}
\item{id}{A proof id or link.}
}
\value{
\code{qr_verify} returns an object of class \code{qr_report}, a list with
\item{ok}{\code{TRUE} only when every counted check passed.}
\item{state}{\code{"ok"}, \code{"pending"} or \code{"failed"}.}
\item{failed, pending, waiting}{Whether a check failed, the random data is not
  public yet, or a check is listed but not counted.}
\item{checks}{One entry per check, each with a \code{name}, a \code{state} and
  a sentence in \code{detail}. \code{as.data.frame} turns them into a table.}

\code{qr_proof} returns the proof record as a list. \code{qr_shape} returns
the API answer, or \code{NULL} when the proof is not an API call or does not
carry what is needed (a very long item list is stored as a fingerprint only).
}
\details{
A proof records the request, the random bytes it used and where those bytes
sit in the published stream. Checking it means:
\enumerate{
\item the bytes still match their fingerprint (SHA-256),
\item re-running the open mapping code on those bytes gives the same result,
\item the block the bytes came from had its fingerprint published before the draw,
\item the published block really holds those bytes at the stated place,
\item the published fingerprints were timestamped in the Bitcoin blockchain,
  so the date in step 3 is not only the service's word,
\item the batch committed next carries the fingerprint of this batch's lock-in
  record, so the record cannot be changed or removed without the next one
  failing to match.
}
A block is published once the service has finished using it, usually within 20
minutes. Until then step 4 is \code{"pending"}, and so is the report. Steps 5
and 6 can be \code{"waiting"}: the timestamp reaches Bitcoin a few hours after
a batch is committed, and the newest batch has nothing after it yet. A waiting
step is listed but not counted.
}
\seealso{\code{\link{qr_engine_run}} for the mapping code itself}
\examples{
\dontrun{
report <- qr_verify("HGMYGWR76R7L")
report
report$ok
}
}
