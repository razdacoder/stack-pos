// covers: spec 0008 AC-28 (the check that keeps test code out of a released till).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaultFeatures, unsafeBuilds } from './check-release-features.mjs';

void test('finds an app build with a test switch, also over several lines', () => {
  assert.equal(unsafeBuilds('pnpm tauri build --features test-keychain').length, 1);
  assert.equal(unsafeBuilds('VITE_TEST_SALE_PANEL=1 pnpm tauri build').length, 1);
  assert.equal(unsafeBuilds('pnpm tauri build \\\n  --features test-keychain').length, 1);
  assert.equal(unsafeBuilds('cargo build --release --all-features -p pos-desktop').length, 1);
});

void test('allows the debug test build, and a release without a switch', () => {
  assert.deepEqual(unsafeBuilds('pnpm tauri build --debug --no-bundle --features test-keychain'), []);
  assert.deepEqual(unsafeBuilds('pnpm tauri build && echo test-keychain'), []);
});

void test('follows default features to the end', () => {
  assert.ok(defaultFeatures({ default: ['a'], a: ['test-keychain'], 'test-keychain': [] }).has('test-keychain'));
  assert.ok(!defaultFeatures({ 'test-keychain': [] }).has('test-keychain'));
});
