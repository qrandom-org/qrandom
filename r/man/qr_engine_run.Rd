\name{qr_engine_run}
\alias{qr_engine_run}
\alias{qr_byte_source}
\alias{qr_engine_version}
\alias{qr_read_timestamp}
\title{The mapping engine and the timestamp reader}
\description{
\code{qr_engine_run} turns a run of random bytes into a result by the public
rules the QRandom service runs. Every step is deterministic given the bytes,
which is what lets anyone re-run a proof. \code{qr_read_timestamp} reads an
OpenTimestamps proof file.
}
\usage{
qr_engine_run(spec, src)
qr_byte_source(data)
qr_engine_version()
qr_read_timestamp(data)
}
\arguments{
\item{spec}{A request, as a list with an \code{op}: \code{"ints"} (with
  \code{lo}, \code{hi}, \code{count} and \code{unique}), \code{"pick"} (with
  \code{weights}), \code{"dice"} (with \code{groups}) or \code{"batch"} (with
  \code{items}).}
\item{src}{A byte source, or the bytes themselves.}
\item{data}{Bytes as a raw vector, or as hex text.}
}
\value{
\code{qr_engine_run} returns the raw result as a list. \code{qr_byte_source}
returns a byte source whose \code{used} counts the bytes read so far.
\code{qr_engine_version} returns the name of the rules, \code{"qr-engine/1"}.

\code{qr_read_timestamp} returns a list with \code{digest}, the SHA-256
fingerprint the proof starts from; \code{bitcoin}, the blocks it ends in, each
with a \code{height} and the Merkle \code{root} it reaches; and
\code{pending}, calendar servers that have not reached Bitcoin yet.
}
\details{
Two rules define everything. \code{uint(bits)} reads \code{ceiling(bits / 8)}
bytes as one big-endian number and keeps the low bits. \code{below(n)} repeats
\code{uint} with the bit length of \code{n - 1} until the value is below
\code{n}: values that are too large are thrown away, never folded back, so
there is no modulo bias.
}
\references{
The full rules: \url{https://github.com/qrandom-org/qrandom/blob/main/SPEC.md}
}
\examples{
src <- qr_byte_source("0102030405")
unlist(qr_engine_run(list(op = "ints", lo = 1, hi = 6, count = 3, unique = FALSE), src))
src$used
}
