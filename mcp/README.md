# QRandom connector for AI assistants

A small [Model Context Protocol](https://modelcontextprotocol.io/) server. It lets Claude and other assistants that speak MCP draw real quantum random numbers from [QRandom](https://www.qrandom.org/) instead of making them up, and hand back the proof link for each draw.

One file, no dependencies. Needs Node 18 or later and a free API key from your [QRandom account](https://www.qrandom.org/account/#api).

## Set up

1. Download [qrandom-mcp.mjs](qrandom-mcp.mjs).
2. Add it to your assistant's MCP settings, with your key:

```json
{
  "mcpServers": {
    "qrandom": {
      "command": "node",
      "args": ["/path/to/qrandom-mcp.mjs"],
      "env": { "QRANDOM_API_KEY": "YOUR_KEY" }
    }
  }
}
```

3. Restart the assistant and ask it for a random number.

The key can also be given as `QRANDOM_KEY`, the name the Python, JavaScript, Go and R libraries read.

## Tools

| Tool | What it does |
|---|---|
| `random_integers` | Whole numbers in a range, with or without repeats |
| `flip_coins` | One or more coin flips |
| `roll_dice` | Dice in notation such as `2d6` or `1d20+2d6` |
| `pick_from_list` | One or more entries from a list |
| `shuffle_list` | A list in random order |
| `random_seed` | One seed for a random number generator, with a proof to cite |
| `assign_groups` | Participants allocated to study arms, in blocks and by ratio |
| `check_proof` | The public record of an earlier result, by its proof id. Needs no key |
| `usage` | How many of today's requests are used and left |

Every draw counts as one request toward the key's daily limit and returns a proof link that anyone can check.

The key stays in your own settings file. The connector sends it only to www.qrandom.org.
