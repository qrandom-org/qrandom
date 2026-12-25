# QRandom for Google Sheets

An Apps Script that adds a QRandom menu to a spreadsheet. It fills cells with quantum random values from [QRandom](https://www.qrandom.org/), writes them once so they do not change when the sheet recalculates, and notes the proof link.

Needs a free API key from your [QRandom account](https://www.qrandom.org/account/#api).

## Set up

1. In your spreadsheet, open Extensions, then Apps Script.
2. Replace what is there with [Code.gs](Code.gs) and save.
3. Reload the spreadsheet. A QRandom menu appears. Google asks you to allow the script the first time you use it.
4. Choose QRandom, then Set API key, and paste your key.

## The menu

| Item | What it does |
|---|---|
| Fill selection with random whole numbers | Asks for the lowest and highest number, then fills every selected cell. The proof link is noted on the first cell |
| Shuffle the selected rows | Puts the selected rows in random order |
| Pick winners from the selected column | Draws winners from the first selected column into a new sheet, with each winner's row and the proof link. Empty cells are skipped |
| Set API key | Saves your key in your own user properties, not in the sheet |
| Requests left today | Shows how much of the daily limit is used |

Shuffles and winner picks are drawn by position, so the contents of your sheet are never sent to QRandom. Each menu action counts as one request.
