#!/usr/bin/env node
/* Bundles src/ into a single self-contained index.html.
   No dependencies, no build tools — it is string concatenation on purpose:
   the whole point of this project is that you can read every line that runs. */
const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, 'src');
const ORDER = ['graph.js', 'algos.js', 'sim.js', 'app.js'];

const shell = fs.readFileSync(path.join(SRC, 'shell.html'), 'utf8');
const js = ORDER.map(f => fs.readFileSync(path.join(SRC, f), 'utf8')).join('\n');
const html = shell + '\n<script>\n' + js + '\n</script>\n</body>\n</html>\n';

const out = path.join(__dirname, 'index.html');
fs.writeFileSync(out, html);

/* The road network lives in data/ and is fetched at runtime rather than
   inlined, so index.html stays small enough to read. */
const data = path.join(__dirname, 'data', 'kumasi-network.json');
if (!fs.existsSync(data)) {
  console.error('missing data/kumasi-network.json — rebuild it with tools/build-kumasi-network.py');
  process.exit(1);
}
console.log('built index.html — ' + (html.length / 1024).toFixed(0) + ' KB from ' + ORDER.length + ' modules');
console.log('road network: data/kumasi-network.json — ' + (fs.statSync(data).size / 1048576).toFixed(2) + ' MB');
