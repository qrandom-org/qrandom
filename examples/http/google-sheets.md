# Google Sheets

A spreadsheet formula cannot set a header, so the key goes in the address. Put this in a cell for ten numbers from 1 to 100, one per row:

```
=IMPORTDATA("https://www.qrandom.org/api/v1/integers?min=1&max=100&count=10&output=text&key=YOUR_KEY")
```

Things to know:

- Anyone who can see the formula can see the key. Create a key just for the sheet on the [account page](https://www.qrandom.org/account/), and delete it if the sheet is shared more widely than you meant.
- Sheets re-runs the formula from time to time, and each run counts as a request and gives new numbers. To keep a result, copy the cells and paste them back as values.
- `output=text` leaves out the proof link. To keep it, call the API from a script and store `proof.url` with the result.
