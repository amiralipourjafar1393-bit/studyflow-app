'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const htmlPath = path.join(__dirname, '..', 'www', 'index.html');
const html = fs.readFileSync(htmlPath, 'utf8');
const match = html.match(/function isExamCompleted\(exam,now=new Date\(\)\)\{[\s\S]*?\n\}/);
assert.ok(match, 'isExamCompleted must exist in the bundled StudyFlow app');

const todayKey = '2026-12-29';
const buildPredicate = new Function('today', match[0] + '; return isExamCompleted;');
const isExamCompleted = buildPredicate(() => todayKey);
const exam = date => ({ date });

assert.equal(isExamCompleted(exam('2026-12-28'), new Date(2026, 11, 29, 7, 0)), true, 'an exam from an earlier day is completed');
assert.equal(isExamCompleted(exam('2026-12-29'), new Date(2026, 11, 29, 7, 59)), false, 'today exam remains upcoming before 8 AM');
assert.equal(isExamCompleted(exam('2026-12-29'), new Date(2026, 11, 29, 8, 0)), true, 'today exam completes exactly at 8 AM');
assert.equal(isExamCompleted(exam('2026-12-29'), new Date(2026, 11, 29, 8, 1)), true, 'today exam remains completed after 8 AM');
assert.equal(isExamCompleted(exam('2026-12-30'), new Date(2026, 11, 29, 9, 0)), false, 'future exam remains upcoming');
assert.equal(isExamCompleted(exam('not-a-date'), new Date(2026, 11, 29, 9, 0)), false, 'invalid dates are not silently completed');

console.log('PASS exam completion cutoff at 8:00 AM');
