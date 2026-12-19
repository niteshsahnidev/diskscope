import * as assert from 'node:assert/strict';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import { parseArgs } from '../src/cli.js';

describe('cli argument parsing', () => {
  it('supports -o and --output= and implies --json', () => {
    const shortRes = parseArgs(['-o', 'report.json', 'src'], '/work');
    assert.equal(shortRes.ok, true);
    if (shortRes.ok) {
      assert.equal(shortRes.options.json, true);
      assert.equal(shortRes.options.outputPath, path.resolve('/work', 'report.json'));
      assert.equal(shortRes.options.targetPath, path.resolve('/work', 'src'));
    }

    const eqRes = parseArgs(['--output=/tmp/out.json'], '/work');
    assert.equal(eqRes.ok, true);
    if (eqRes.ok) {
      assert.equal(eqRes.options.json, true);
      assert.equal(eqRes.options.outputPath, '/tmp/out.json');
    }
  });

  it('rejects missing output path value', () => {
    const res = parseArgs(['-o'], '/work');
    assert.equal(res.ok, false);
  });
});
