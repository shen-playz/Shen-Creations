import test from 'node:test';
import assert from 'node:assert/strict';
import {buildWhatsAppUrl, computeFloatingWhatsAppBottom} from './whatsappWidget.ts';

test('buildWhatsAppUrl formats international, local, and empty phone numbers cleanly', () => {
  assert.equal(buildWhatsAppUrl('+1 (555) 234-5678'), 'https://wa.me/15552345678');
  assert.equal(buildWhatsAppUrl('+94 77 123 4567'), 'https://wa.me/94771234567');
  assert.equal(buildWhatsAppUrl('0094771234567'), 'https://wa.me/94771234567');
  assert.equal(buildWhatsAppUrl('0771234567'), 'https://wa.me/94771234567');
  assert.equal(buildWhatsAppUrl(''), '');
  assert.equal(buildWhatsAppUrl('   '), '');
  assert.equal(buildWhatsAppUrl('123'), '');
});

test('computeFloatingWhatsAppBottom stays fixed at baseBottomPx until footer enters, then docks above footer', () => {
  assert.equal(
    computeFloatingWhatsAppBottom({viewportHeight: 900, footerTop: 3200, baseBottomPx: 66}),
    66,
  );
  assert.equal(
    computeFloatingWhatsAppBottom({viewportHeight: 900, footerTop: 900, baseBottomPx: 66}),
    66,
  );
  assert.equal(
    computeFloatingWhatsAppBottom({viewportHeight: 900, footerTop: 800, baseBottomPx: 66}),
    116,
  );
  assert.equal(
    computeFloatingWhatsAppBottom({viewportHeight: 900, footerTop: 550, baseBottomPx: 66}),
    366,
  );
  assert.equal(
    computeFloatingWhatsAppBottom({viewportHeight: 844, footerTop: null, baseBottomPx: 54}),
    54,
  );
});
