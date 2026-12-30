'use strict';

const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const root = path.resolve(__dirname, '../../..');
const { expectedTests, suites } = require('./suite-manifest.json');
const baseline = require('./lint-baseline.json');

function run(script, args) {
  execFileSync(process.execPath, [path.join(root, 'node_modules', script), ...args], { cwd: root, stdio: 'inherit' });
}

function lint(workspace, args) {
  const output = spawnSync(process.execPath, [
    path.join(root, 'node_modules/eslint/bin/eslint.js'), ...args, '--format', 'json',
  ], { cwd: path.join(root, workspace), encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  assert.ok(!output.error && [0, 1].includes(output.status), workspace + ' ESLint failed to produce results');
  return JSON.parse(output.stdout).flatMap(file => file.messages.map(message => [
    path.relative(root, file.filePath).split(path.sep).join('/'),
    message.severity === 2 ? 'error' : 'warning',
    message.ruleId,
    message.message,
  ]));
}

function checkLint() {
  const diagnostics = [
    ...lint('backend', ['src/', '--ext', '.ts']),
    ...lint('frontend', ['.', '--ext', 'ts,tsx', '--report-unused-disable-directives', '--max-warnings', '0']),
  ];
  assert.equal(baseline.length, 141);
  const counts = new Map();
  for (const diagnostic of baseline) {
    const key = JSON.stringify(diagnostic);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const additions = diagnostics.filter(diagnostic => {
    const key = JSON.stringify(diagnostic);
    const count = counts.get(key) ?? 0;
    if (!count) return true;
    counts.set(key, count - 1);
    return false;
  });
  assert.deepEqual(additions, [], 'New lint diagnostics');
  console.log(`Lint: ${diagnostics.length} current, ${baseline.length} approved, zero new diagnostics`);
}

function checkSuiteManifest() {
  const backend = path.join(root, 'backend');
  const files = fs.readdirSync(path.join(backend, 'src'), { recursive: true })
    .map(file => 'src/' + file.split(path.sep).join('/'))
    .filter(file => /(?:^|\/)__tests__\/[^/]+\.test\.ts$/.test(file));
  assert.equal(suites.length, 34);
  assert.deepEqual(files.sort(), [...suites].sort(), 'The discovered files differ from the explicit baseline');

  const artifacts = fs.mkdtempSync(path.join(os.tmpdir(), 'rscrm-ci-'));
  const output = path.join(artifacts, 'jest.json');
  try {
    const result = spawnSync(process.execPath, [
      path.join(root, 'node_modules/jest/bin/jest.js'), '--runTestsByPath', '--runInBand',
      '--forceExit=false', '--detectOpenHandles', '--silent', '--json', '--outputFile', output, ...suites,
    ], { cwd: backend, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024, timeout: 20 * 60 * 1000 });
    process.stdout.write(result.stdout ?? '');
    process.stderr.write(result.stderr ?? '');
    assert.ok(!result.error, 'Jest failed to complete naturally');
    assert.equal(result.status, 0, 'Jest failed');
    assert.doesNotMatch(result.stderr + result.stdout, /Jest has detected the following|force exiting Jest|did not exit/i);
    const summary = JSON.parse(fs.readFileSync(output, 'utf8'));
    const executed = summary.testResults.map(row => path.relative(backend, row.name).split(path.sep).join('/')).sort();
    assert.deepEqual(executed, [...suites].sort(), 'The executed paths differ from the explicit baseline');
    assert.equal(summary.numPassedTestSuites, suites.length);
    assert.equal(summary.numPassedTests, expectedTests);
    assert.equal(summary.numTotalTests, expectedTests);
    assert.equal(summary.numPendingTests, 0);
    assert.equal(summary.numTodoTests, 0);
    console.log(`Verified ${expectedTests} passing tests across ${suites.length} explicit suites`);
  } finally {
    fs.rmSync(artifacts, { recursive: true, force: true });
  }
}

assert.equal(process.version, 'v24.24.0');
assert.equal(process.platform, 'linux', 'The release gate requires Linux');
assert.ok(Object.values(os.networkInterfaces()).flat().every(address => address.internal),
  'Tests require an isolated network namespace with only loopback');
const database = new URL(process.env.TEST_DATABASE_URL);
const redis = new URL(process.env.TEST_REDIS_URL);
assert.equal(database.hostname, '127.0.0.1');
assert.equal(database.pathname, '/rscrm_ci_test');
assert.equal(redis.hostname, '127.0.0.1');
assert.equal(redis.protocol, 'redis:');
assert.equal(process.env.DATABASE_URL, process.env.TEST_DATABASE_URL);

require('esbuild').transformSync('const value: number = 1', { loader: 'ts' });
require('rollup');
require('msgpackr-extract');
const { pack, unpack, isNativeAccelerationEnabled } = require('msgpackr');
assert.equal(isNativeAccelerationEnabled, true);
assert.equal(unpack(pack('ci')), 'ci');
require('socket.io');

const schema = 'backend/prisma/schema.prisma';
const prisma = 'prisma/build/index.js';
run(prisma, ['validate', '--schema', schema]);
run(prisma, ['migrate', 'deploy', '--schema', schema]);
run(prisma, ['migrate', 'diff', '--from-schema-datasource', schema, '--to-schema-datamodel', schema, '--exit-code']);
checkSuiteManifest();
checkLint();
