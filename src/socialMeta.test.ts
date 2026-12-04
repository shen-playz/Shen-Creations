import test from 'node:test';
import assert from 'node:assert/strict';
import {createDefaultPortfolio} from './portfolioConfig';
import {
  buildPortfolioSocialMeta,
  injectMetaIntoHtml,
  renderSocialMetaHtml,
} from './socialMeta';

test('buildPortfolioSocialMeta derives title, description, and custom image dynamically', () => {
  const portfolio = createDefaultPortfolio();
  portfolio.fields.logo = 'SHEHAN STUDIO';
  portfolio.fields.l1 = 'DESIGN';
  portfolio.fields.l2 = 'SYSTEMS';
  portfolio.fields.botp = 'Bespoke motion direction and web experiences for modern brands.';
  portfolio.works[0] = {
    slot: 0,
    title: 'Poster',
    src: '/uploads/poster-1.png',
    kind: 'image',
    custom: true,
    fileName: 'poster-1.png',
  };

  const meta = buildPortfolioSocialMeta(portfolio, 'https://shehan.studio/');
  assert.equal(meta.siteName, 'SHEHAN STUDIO');
  assert.equal(meta.title, 'SHEHAN STUDIO — DESIGN SYSTEMS');
  assert.ok(meta.description.includes('Bespoke motion direction'));
  assert.equal(meta.canonicalUrl, 'https://shehan.studio/');
  assert.equal(meta.imageUrl, 'https://shehan.studio/uploads/poster-1.png');
});

test('renderSocialMetaHtml escapes unsafe characters and includes OpenGraph & Twitter tags', () => {
  const portfolio = createDefaultPortfolio();
  portfolio.fields.logo = 'A & "B" <Studio>';
  const meta = buildPortfolioSocialMeta(portfolio, 'https://example.com');
  const html = renderSocialMetaHtml(meta);

  assert.ok(html.includes('property="og:title"'));
  assert.ok(html.includes('name="twitter:card" content="summary_large_image"'));
  assert.ok(html.includes('name="twitter:description"'));
  assert.ok(!html.includes('<Studio>'));
  assert.ok(html.includes('&lt;Studio&gt;'));
  assert.ok(html.includes('&quot;B&quot;'));
});

test('injectMetaIntoHtml replaces head tags cleanly and escapes JSON-LD script breaks', () => {
  const portfolio = createDefaultPortfolio();
  portfolio.fields.l1 = '</script><script>alert(1)</script>';
  const meta = buildPortfolioSocialMeta(portfolio, 'https://example.com');
  const template = '<html><head><title>Old</title><meta property="og:title" content="Old" /></head><body></body></html>';
  const result = injectMetaIntoHtml(template, meta);

  assert.ok(!result.includes('<title>Old</title>'));
  assert.ok(!result.includes('content="Old"'));
  assert.ok(!result.includes('<script>alert(1)</script>'));
  assert.ok(result.includes('\\u003c/script>'));
});
