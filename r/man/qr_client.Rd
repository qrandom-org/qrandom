\name{qr_client}
\alias{qr_client}
\alias{qr_usage}
\title{A QRandom API client}
\description{
\code{qr_client} holds your API key and the site to call. Every drawing
function takes a \code{client} argument that defaults to \code{qr_client()},
which reads the key from the \code{QRANDOM_KEY} environment variable.

\code{qr_usage} reads today's allowance. It does not count as a request.
}
\usage{
qr_client(api_key = Sys.getenv("QRANDOM_KEY"), base_url = "https://www.qrandom.org",
          timeout = 30)

qr_usage(client = qr_client())
}
\arguments{
\item{api_key}{Your key from \url{https://www.qrandom.org/account/} (API keys tab).}
\item{base_url}{The site to call. Only change it for testing.}
\item{timeout}{Seconds to wait for an answer.}
\item{client}{A client made by \code{qr_client}.}
}
\value{
\code{qr_client} returns a client. After each call its \code{limit} and
\code{remaining} hold the day's allowance from the response.

\code{qr_usage} returns a list: limit, used, left, day and reset time.
}
\details{
When the API refuses a request the function stops with a condition of class
\code{qr_error}. Its \code{status} is the HTTP status, 0 when the service
could not be reached.
}
\examples{
\dontrun{
q <- qr_client("YOUR_KEY")
qr_integers(1, 100, count = 5, client = q)
qr_usage(q)$left
}
}
