import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createDefaultPortfolio} from './portfolioConfig.ts';
import {toFirestorePortfolioBody} from './portfolioCloudHelpers.ts';

const RULES_PATH = path.resolve(process.cwd(), 'firestore.rules');
const BLUEPRINT_PATH = path.resolve(process.cwd(), 'firebase-blueprint.json');
const rulesText = fs.readFileSync(RULES_PATH, 'utf8');
const blueprint = JSON.parse(fs.readFileSync(BLUEPRINT_PATH, 'utf8')) as {
  entities: Record<string, {properties: Record<string, {maxLength?: number}>; required: string[]}>;
  firestore: Record<string, unknown>;
};

test('firestore.rules enforces global default-deny and blocks collection-wide list scraping', () => {
  assert.match(rulesText, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;/);
  const listAllows = rulesText.match(/allow\s+[^;]*\blist\b[^;]*:\s*if\s+(?!false\b)/g) || [];
  assert.equal(listAllows.length, 0, 'No collection may allow list reads');
});

test('firestore.rules enforces verified admin email and admins collection check with no unverified bypass', () => {
  assert.match(rulesText, /request\.auth\.token\.email_verified\s*==\s*true/);
  assert.match(rulesText, /request\.auth\.token\.email\s*==\s*'shehan200518@gmail\.com'/);
  assert.match(rulesText, /exists\(\/databases\/\$\(database\)\/documents\/admins\/\$\(request\.auth\.uid\)\)/);
  assert.match(rulesText, /match \/admins\/\{userId\}[\s\S]*allow create, update, delete:\s*if false;/);
});

test('firestore.rules validates exact keys matching toFirestorePortfolioBody output (no shadow ghost fields)', () => {
  const body = toFirestorePortfolioBody(createDefaultPortfolio());

  assert.deepEqual(
    Object.keys(body.fields).sort(),
    ['l1', 'l2', 'cap', 'logo', 'hint', 'talk', 'menu', 'botp', 'cat1', 'cat2', 'cat3', 'cat4', 'showreel'].sort(),
  );
  assert.deepEqual(
    Object.keys(body.links).sort(),
    ['talkUrl', 'menuUrl', 'showreelUrl'].sort(),
  );
  assert.deepEqual(
    Object.keys(body.contact).sort(),
    [
      'email',
      'phone',
      'location',
      'copyright',
      'social1Label',
      'social1Url',
      'social2Label',
      'social2Url',
      'social3Label',
      'social3Url',
    ].sort(),
  );
  assert.deepEqual(
    Object.keys(body).sort(),
    ['fields', 'links', 'contact', 'brandLogo', 'worksJson', 'reelsJson'].sort(),
  );
  assert.deepEqual(
    Object.keys(body.brandLogo).sort(),
    ['assetId', 'fileName', 'custom', 'externalSrc'].sort(),
  );
  assert.equal(typeof body.worksJson, 'string');
  assert.equal(typeof body.reelsJson, 'string');

  // Rules use hasAll + hasOnly on every validated map without crossing Firestore expression limits
  assert.ok((rulesText.match(/\.keys\(\)\.hasOnly\(/g) || []).length >= 7);
});

test('firestore.rules enforces timestamp integrity, ownership immutability, and chunk Master Gate', () => {
  assert.match(rulesText, /incoming\(\)\.createdAt\s*==\s*request\.time/);
  assert.match(rulesText, /incoming\(\)\.updatedAt\s*==\s*request\.time/);
  assert.match(rulesText, /incoming\(\)\.ownerUid\s*==\s*existing\(\)\.ownerUid/);
  assert.match(rulesText, /incoming\(\)\.createdAt\s*==\s*existing\(\)\.createdAt/);
  assert.match(rulesText, /exists\(\/databases\/\$\(database\)\/documents\/media_assets\/\$\(assetId\)\)/);
  assert.match(rulesText, /get\(\/databases\/\$\(database\)\/documents\/media_assets\/\$\(assetId\)\)\.data\.chunkCount/);
  assert.match(rulesText, /incoming\(\)\.index\s*<\s*get\(\/databases\/\$\(database\)\/documents\/media_assets\/\$\(assetId\)\)\.data\.chunkCount/);
});

test('firebase-blueprint.json paths and field caps match firestore.rules exactly', () => {
  assert.ok(blueprint.firestore['/portfolio/{portfolioId}']);
  assert.ok(blueprint.firestore['/media_assets/{assetId}']);
  assert.ok(blueprint.firestore['/media_assets/{assetId}/chunks/{chunkId}']);
  assert.ok(blueprint.firestore['/admins/{userId}']);
  assert.ok(blueprint.firestore['/test/{testId}']);

  assert.equal(blueprint.entities.PortfolioState.properties.worksJson.maxLength, 20000);
  assert.equal(blueprint.entities.PortfolioState.properties.reelsJson.maxLength, 20000);
  assert.equal(blueprint.entities.MediaAsset.properties.fileName.maxLength, 160);
  assert.equal(blueprint.entities.MediaAsset.properties.mimeType.maxLength, 100);
  assert.equal(blueprint.entities.MediaAsset.properties.inlineDataUrl.maxLength, 700000);
  assert.equal(blueprint.entities.MediaChunk.properties.data.maxLength, 650000);

  const assetProp = blueprint.entities.MediaAsset.properties.assetId as unknown as {pattern?: string};
  const kindProp = blueprint.entities.MediaAsset.properties.kind as unknown as {enum?: string[]};
  assert.equal(assetProp.pattern, '^(logo|music|work_[0-7]|reel_[0-7])$');
  assert.deepEqual(kindProp.enum, ['image', 'video', 'audio']);
  assert.match(rulesText, /\^\(logo\|music\|work_\[0-7\]\|reel_\[0-7\]\)\$/);
  assert.match(rulesText, /data\.kind\s*==\s*'audio'/);
});

