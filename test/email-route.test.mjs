import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../scripts/write-email-route.mjs', import.meta.url));

test('the static email route publishes only the public ID and only for an opted-in production build', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'portfolio-email-test-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  mkdirSync(join(cwd, 'dist'));
  function build(context, id) {
    return spawnSync(process.execPath, [script], {
      cwd,
      env: { CONTEXT: context, FORMSPREE_FORM_ID: id, OTHER_SETTING: 'never-publish-this' },
      encoding: 'utf8',
    });
  }
  for (const [context, id, expected] of [
    ['production', ' testform ', 'testform'],
    ['production', '', null],
    ['deploy-preview', 'testform', null],
    ['branch-deploy', 'testform', null],
    ['', 'testform', null],
  ]) {
    const res = build(context, id);
    assert.equal(res.status, 0, res.stderr);
    assert.deepEqual(JSON.parse(readFileSync(join(cwd, 'dist/email-route.json'), 'utf8')), {
      formId: expected,
    });
  }
  for (const invalid of ['https://formspree.io/f/testform', 'owner@example.invalid', '../other']) {
    assert.notEqual(build('production', invalid).status, 0);
  }
});
