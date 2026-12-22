import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));

const ROOT = join(__dirname, '..');

// the configuration the board approved in ONN-26, as ONN-627 rewrote it to
// make Renovate quieter
const EXPECTED_CONFIG = {
  '$schema': 'https://docs.renovatebot.com/renovate-schema.json',
  extends: [ 'config:recommended' ],
  timezone: 'Europe/Amsterdam',
  schedule: [ 'before 6am on monday' ],
  dependencyDashboard: false,
  vulnerabilityAlerts: {
    description: 'A security update does not wait for the weekly window.',
    schedule: [ 'at any time' ]
  },
  packageRules: [
    {
      description: 'Every GitHub Actions update in one pull request, majors included.',
      matchManagers: [ 'github-actions' ],
      groupName: 'github-actions',
      separateMajorMinor: false
    }
  ]
};

// renovate is not a dependency of this package; the validator comes from the
// registry, which takes about a minute on a cold npm cache
const VALIDATOR_TIMEOUT = 600_000;

function readConfig() {
  return JSON.parse(readFileSync(join(ROOT, 'renovate.json'), 'utf8'));
}

function actionsRules(config) {
  return config.packageRules.filter(function(rule) {
    return JSON.stringify(rule.matchManagers) === JSON.stringify([ 'github-actions' ]);
  });
}

test('ONN-26 @AC-1: renovate.json at the repo root holds the approved configuration', function() {
  assert.deepEqual(readConfig(), EXPECTED_CONFIG);
});

test('ONN-627 @AC-1: one rule groups every GitHub Actions update, majors included', function() {
  const rules = actionsRules(readConfig());

  assert.equal(rules.length, 1, 'expected exactly one rule for the github-actions manager');
  assert.ok(rules[0].groupName, 'without a groupName every update gets its own pull request');
  assert.equal(
    rules[0].separateMajorMinor,
    false,
    'without separateMajorMinor false a major splits off into a pull request of its own'
  );
});

test('ONN-627 @AC-2: pull requests come in a weekly window, security updates at any time', function() {
  const config = readConfig();

  assert.ok(config.schedule && config.schedule.length > 0, 'no schedule, so PRs come at any time');
  assert.equal(config.timezone, 'Europe/Amsterdam', 'the window is read in the board\'s timezone');
  assert.deepEqual(
    config.vulnerabilityAlerts.schedule,
    [ 'at any time' ],
    'a vulnerability fix may not wait for monday'
  );
});

test('ONN-627 @AC-3: the Dependency Dashboard is off', function() {
  assert.equal(
    readConfig().dependencyDashboard,
    false,
    'Renovate would keep a Dependency Dashboard issue open'
  );
});

test('ONN-627 @AC-4: nothing automerges', function() {
  // read as text: the rule is removed, not set to false, so the word may not be
  // in the file at all -- the ruleset on main wants QA's approval, so Renovate
  // could never merge anything itself
  const text = readFileSync(join(ROOT, 'renovate.json'), 'utf8');

  assert.equal(text.toLowerCase().includes('automerge'), false, 'renovate.json still mentions automerge');
});

// ONN-627 @AC-6: the same validator command runs in all seven OnnoH repos
test('ONN-26 @AC-2: renovate-config-validator accepts renovate.json', { timeout: VALIDATOR_TIMEOUT }, function() {
  const result = spawnSync(
    'npx',
    [ '--yes', '--package', 'renovate', 'renovate-config-validator', 'renovate.json' ],
    { cwd: ROOT, encoding: 'utf8', timeout: VALIDATOR_TIMEOUT }
  );

  assert.equal(
    result.status,
    0,
    `renovate-config-validator exited ${result.status}:\n${result.stderr || result.stdout}`
  );
});

// AC-3 and AC-4 of ONN-26 are about the pull request itself -- the state of the
// checks on its head commit, and the paths it changes against its base -- which
// no job inside the same run can observe. They are the handoff gate,
// scripts/verify-handoff.js, run against the pull request before QA.
