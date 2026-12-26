// Open an entry form: a page where people enter a draw themselves, from a link or a QR code.
// At the closing time the form shuts by itself and its entries become the locked list of an announced draw.
//
//   npm install qrandom-org
//   node entry-form.mjs "Spring fair raffle" 48        opens a form that closes in 48 hours
//   node entry-form.mjs GU4TK3Y3GS                     shows how a form is doing
//
// Set QRANDOM_KEY to your API key first.
import { QRandom } from 'qrandom-org';

const q = new QRandom();
const [first, hours] = process.argv.slice(2);

if (!first) {
  console.error('usage: node entry-form.mjs "<title>" <hours open>   or   node entry-form.mjs <form id>');
  process.exit(1);
}

if (hours) {
  const form = await q.createForm({
    title: first,
    closesAt: new Date(Date.now() + Number(hours) * 3600e3),
    winners: 1,
    backups: 2,
  });
  console.log(`Entry page:        ${form.url}`);
  console.log(`Code to scan:      ${form.pictures.qr}`);
  console.log(`Picture to post:   ${form.pictures.wide}`);
  console.log(`Sign to print:     ${form.pictures.tall}`);
  console.log(`Entries close:     ${form.closes_at}`);
  console.log(`The draw runs:     ${form.draw_at}`);
  console.log(`\nCheck on it later: node entry-form.mjs ${form.id}`);
} else {
  const form = await q.getForm(first);
  console.log(`${form.title}: ${form.status}, ${form.entry_count} entries`);
  if (form.draw) {
    const draw = await q.getDraw(form.draw.id);
    console.log(`Draw page: ${draw.url}`);
    if (draw.status === 'drawn') {
      draw.winners.forEach((name, k) => console.log(`  ${k + 1}. ${name}`));
      console.log(`Certificate to print: ${draw.certificate}`);
    } else {
      console.log(`The draw runs at ${draw.draw_at}.`);
    }
  } else if (form.note) {
    console.log(form.note);
  }
}
