# Examples

Every example reads your API key from the `QRANDOM_KEY` environment variable. Get a free key on the [account page](https://www.qrandom.org/account/) (API keys tab).

## Plain HTTP calls

The API is ordinary GET requests, so any language with an HTTP client can use it. These call it directly, with no package.

| Language | File | Run here before publishing |
|---|---|---|
| curl | [http/curl.sh](http/curl.sh) | yes |
| PowerShell | [http/powershell.ps1](http/powershell.ps1) | yes |
| Python | [http/python_stdlib.py](http/python_stdlib.py) | yes |
| JavaScript | [http/node_fetch.mjs](http/node_fetch.mjs) | yes |
| Go | [http/go/main.go](http/go/main.go) | yes |
| C# | [http/csharp/Program.cs](http/csharp/Program.cs) | yes |
| PHP | [http/php.php](http/php.php) | no |
| Ruby | [http/ruby.rb](http/ruby.rb) | no |
| Java | [http/Java.java](http/Java.java) | no |
| Rust | [http/rust.rs](http/rust.rs) | no |
| Google Sheets | [http/google-sheets.md](http/google-sheets.md) | no |

The ones marked "no" were written with care but not run, because those tools were not on the machine used. If one needs a fix, please [open an issue](https://github.com/qrandom-org/qrandom/issues).

For any other language, [openapi.yaml](../openapi.yaml) describes every endpoint and can generate a client.

## Small programs

These use the packages.

| Program | What it does | Run here before publishing |
|---|---|---|
| [apps/giveaway.py](apps/giveaway.py) | Draws winners from a file of entries, prints the proof link and checks the proof. | yes |
| [apps/classroom-picker.mjs](apps/classroom-picker.mjs) | Shuffles a class once, then calls on one student each time you press Enter. | yes |
| [apps/discord-bot.mjs](apps/discord-bot.mjs) | A Discord bot with `/roll` and `/pick` that posts the proof link with each answer. | no |
