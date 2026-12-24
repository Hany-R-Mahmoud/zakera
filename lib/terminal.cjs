// Questions to the person at the terminal. A hook, a pipe or an agent's shell tool has no terminal, so it
// can never answer one.
'use strict';
const fs = require('node:fs');
const tty = require('node:tty');

function atTerminal() { return tty.isatty(0) && tty.isatty(1); }

// The line the person typed, trimmed and in lower case; '' when there is none.
function answer(question) {
  if (!atTerminal()) return '';
  fs.writeSync(1, question);
  const buffer = Buffer.alloc(64);
  // A terminal may be in non-blocking mode: "nothing typed yet" comes back as EAGAIN, so wait and read again.
  for (let waited = 0; waited < 300_000; waited += 100) {
    try { return buffer.toString('utf8', 0, fs.readSync(0, buffer, 0, 64)).trim().toLowerCase(); }
    catch (error) { if (error?.code !== 'EAGAIN') return ''; }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
  }
  return '';
}

function confirmed(question) { return answer(question) === 'yes'; }

module.exports = { atTerminal, answer, confirmed };
