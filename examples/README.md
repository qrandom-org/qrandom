# Examples

Every example reads your API key from the `QRANDOM_KEY` environment variable. Get a free key on the [account page](https://www.qrandom.org/account/) (API keys tab).

## Plain HTTP calls

The API is ordinary GET requests, so any language with an HTTP client can use it. These call it directly, with no package.

| Language | File |
|---|---|
| curl | [http/curl.sh](http/curl.sh) |
| PowerShell | [http/powershell.ps1](http/powershell.ps1) |
| Python | [http/python_stdlib.py](http/python_stdlib.py) |
| JavaScript | [http/node_fetch.mjs](http/node_fetch.mjs) |
| Go | [http/go/main.go](http/go/main.go) |
| C# | [http/csharp/Program.cs](http/csharp/Program.cs) |
| PHP | [http/php.php](http/php.php) |
| Ruby | [http/ruby.rb](http/ruby.rb) |
| Java | [http/Java.java](http/Java.java) |
| Rust | [http/rust.rs](http/rust.rs) |
| Google Sheets | [http/google-sheets.md](http/google-sheets.md) |

If an example needs a fix, please [open an issue](https://github.com/qrandom-org/qrandom/issues).

For any other language, [openapi.yaml](../openapi.yaml) describes every endpoint and can generate a client.

## Small programs

These use the packages.

| Program | What it does |
|---|---|
| [apps/giveaway.py](apps/giveaway.py) | Draws winners from a file of entries, prints the proof link and checks the proof. |
| [apps/classroom-picker.mjs](apps/classroom-picker.mjs) | Shuffles a class once, then calls on one student each time you press Enter. |
| [apps/discord-bot.mjs](apps/discord-bot.mjs) | A Discord bot with `/roll` and `/pick` that posts the proof link with each answer. |
