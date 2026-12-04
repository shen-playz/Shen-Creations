import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ADMIN_SECTIONS,
  isAdminSectionVisible,
  isEditableTargetElement,
  resolveNextAdminSection,
} from './adminSections.ts';

test('ADMIN_SECTIONS includes All, Website Copy, Works, Reels, and Meta & Backup in order', () => {
  assert.deepEqual(
    ADMIN_SECTIONS.map(s => s.id),
    ['all', 'copy', 'works', 'reels', 'backup'],
  );
});

test('ArrowRight and ArrowLeft cycle cleanly between editing sections when not editing text', () => {
  assert.equal(resolveNextAdminSection('all', 'ArrowRight'), 'copy');
  assert.equal(resolveNextAdminSection('copy', 'ArrowRight'), 'works');
  assert.equal(resolveNextAdminSection('works', 'ArrowRight'), 'reels');
  assert.equal(resolveNextAdminSection('reels', 'ArrowRight'), 'backup');
  assert.equal(resolveNextAdminSection('backup', 'ArrowRight'), 'all');

  assert.equal(resolveNextAdminSection('all', 'ArrowLeft'), 'backup');
  assert.equal(resolveNextAdminSection('works', 'ArrowLeft'), 'copy');
});

test('Arrow keys inside text inputs/textareas are ignored unless Alt modifier is held', () => {
  assert.equal(
    resolveNextAdminSection('copy', 'ArrowRight', {isEditableTarget: true}),
    null,
  );
  assert.equal(
    resolveNextAdminSection('copy', 'ArrowLeft', {isEditableTarget: true}),
    null,
  );
  assert.equal(
    resolveNextAdminSection('copy', 'ArrowRight', {isEditableTarget: true, altKey: true}),
    'works',
  );
});

test('Tablist supports ArrowUp, ArrowDown, Home, and End navigation without capturing global vertical scroll arrows', () => {
  assert.equal(resolveNextAdminSection('copy', 'ArrowDown', {inTabList: true}), 'works');
  assert.equal(resolveNextAdminSection('works', 'ArrowUp', {inTabList: true}), 'copy');
  assert.equal(resolveNextAdminSection('works', 'Home', {inTabList: true}), 'all');
  assert.equal(resolveNextAdminSection('works', 'End', {inTabList: true}), 'backup');

  // Vertical arrows outside tablist remain free for normal page scrolling
  assert.equal(resolveNextAdminSection('works', 'ArrowDown', {inTabList: false}), null);
  assert.equal(resolveNextAdminSection('works', 'ArrowUp', {inTabList: false}), null);
});

test('isEditableTargetElement identifies form inputs and contentEditable elements safely', () => {
  assert.equal(isEditableTargetElement({tagName: 'input'}), true);
  assert.equal(isEditableTargetElement({tagName: 'TEXTAREA'}), true);
  assert.equal(isEditableTargetElement({tagName: 'SELECT'}), true);
  assert.equal(isEditableTargetElement({tagName: 'div', isContentEditable: true}), true);
  assert.equal(isEditableTargetElement({tagName: 'BUTTON'}), false);
  assert.equal(isEditableTargetElement(null), false);
});

test('isAdminSectionVisible shows all panels in all view and isolates selected panel otherwise', () => {
  assert.equal(isAdminSectionVisible('all', 'copy'), true);
  assert.equal(isAdminSectionVisible('all', 'works'), true);
  assert.equal(isAdminSectionVisible('all', 'reels'), true);
  assert.equal(isAdminSectionVisible('all', 'backup'), true);

  assert.equal(isAdminSectionVisible('works', 'works'), true);
  assert.equal(isAdminSectionVisible('works', 'copy'), false);
  assert.equal(isAdminSectionVisible('works', 'reels'), false);
});
