'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const dir = path.join(__dirname,'../sprints/results');
const report = base => execFileSync(process.execPath, [
  path.join(__dirname,'benchmark.cjs'), 'report', path.join(dir,'10-candidate.json'), path.join(dir,base)
], { encoding:'utf8', timeout:15000 });
const summary = report('10-reference.json');
report('10-release.json');
assert.match(summary,/pairs-19, pairs-20/);
const exams = require('../sprints/results/10-exams.json');
assert.deepEqual(exams.map(e=>e.answered_by.ok),[72,36,72]);
assert.equal(exams[2].extra_lessons,1024);
for (const [index,exam] of exams.entries()) {
  assert.equal(exam.status,'passed');
  assert.deepEqual(Object.values(exam.counts).map(group=>group.asked),index===1?[12,12,12]:[24,24,24]);
}
const session = require('../sprints/results/10-session.json');
assert.equal(session.version,1);
assert.equal(session.fixture,'1d94e0497d469b2c48ef45dd69f4bab27cb046047639ce70135490fbe124c177');
assert.deepEqual(session.runs.map(run=>run.rows[0].initial),[24,17,25,25,25,25]);
assert.deepEqual(session.runs.slice(2).map(r=>[r.adaptive,r.chars]),[[false,1500],[true,1500],[false,750],[true,750]]);
for (const run of session.runs) {
  assert.equal(run.rows.length,run.original ? 6 : 8);
  assert.equal(run.rows.flatMap(row=>row.ids).length,run.adaptive ? 5 : 0);
  for (const row of run.rows) {
    assert.deepEqual(row.ids,row.expected);
    assert.equal(row.chars === 0, row.step !== 'start' && !row.expected.length);
    assert(row.chars <= (row.step === 'start' ? 6000 : run.chars));
  }
}
const file = path.join(dir,'10-summary.md');
if (process.argv[2] === '--write') fs.writeFileSync(file,summary);
else assert.equal(fs.readFileSync(file,'utf8'),summary);
console.log('Archive, both comparisons, exams and session rows verified.');
