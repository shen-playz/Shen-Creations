import React, {useMemo, useState} from 'react';
import {Check, Copy, Globe, Share2} from 'lucide-react';
import {PortfolioData} from './portfolioConfig.ts';
import {buildPortfolioSocialMeta, renderSocialMetaHtml} from './socialMeta.ts';

type PreviewTab = 'opengraph' | 'twitter' | 'search';

interface SocialMetaSectionProps {
  portfolio: PortfolioData;
}

export default function SocialMetaSection({portfolio}: SocialMetaSectionProps) {
  const [tab, setTab] = useState<PreviewTab>('opengraph');
  const [copied, setCopied] = useState(false);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const host = typeof window !== 'undefined' ? window.location.host : 'your-portfolio.app';

  const meta = useMemo(
    () => buildPortfolioSocialMeta(portfolio, origin),
    [portfolio, origin],
  );
  const metaHtml = useMemo(() => renderSocialMetaHtml(meta), [meta]);
  const visualPreviewImage = useMemo(() => {
    if (meta.imageUrl) return meta.imageUrl;
    const blobWork = portfolio.works.find(
      w => w.kind === 'image' && typeof w.src === 'string' && w.src.startsWith('blob:'),
    );
    return blobWork?.src || null;
  }, [meta.imageUrl, portfolio.works]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(metaHtml);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {}
  };

  return (
    <section
      aria-label="Social Media Meta Tags Generator and Preview"
      className="rounded-xl border border-[rgba(244,241,234,0.14)] bg-[#101013] p-5 md:p-6 space-y-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[rgba(244,241,234,0.12)] pb-3.5">
        <div>
          <div className="flex items-center gap-2">
            <Share2 className="w-4 h-4 text-[#f4f1ea]" />
            <h2 className="text-base font-medium tracking-tight">Social Share &amp; Meta Tags</h2>
          </div>
          <p className="text-xs text-[#8d8b86] mt-0.5">
            Live OpenGraph &amp; Twitter link preview generated from your portfolio title, description, and uploaded image.
          </p>
        </div>

        <div className="flex items-center gap-1.5 rounded-full border border-[rgba(244,241,234,0.16)] bg-[#0a0a0b] p-1" role="tablist" aria-label="Meta preview platform">
          {(
            [
              {id: 'opengraph', label: 'OpenGraph'},
              {id: 'twitter', label: 'X / Twitter'},
              {id: 'search', label: 'Search'},
            ] as const
          ).map(item => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              onClick={() => setTab(item.id)}
              className={`h-7 px-3 rounded-full text-[11px] font-['IBM_Plex_Mono',monospace] transition-colors ${
                tab === item.id
                  ? 'bg-[#f4f1ea] text-[#0a0a0b] font-medium'
                  : 'text-[#8d8b86] hover:text-[#f4f1ea]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Live Visual Share Preview */}
      {tab === 'search' ? (
        <div className="rounded-xl border border-[rgba(244,241,234,0.12)] bg-[#0a0a0b] p-4 space-y-1.5" data-testid="meta-preview-search">
          <div className="flex items-center gap-2 text-xs text-[#8d8b86]">
            <Globe className="w-3.5 h-3.5" />
            <span className="font-['IBM_Plex_Mono',monospace] text-[11px] truncate">
              {meta.canonicalUrl || host}
            </span>
          </div>
          <div className="text-base font-medium text-[#9ecbff] leading-snug">
            {meta.title}
          </div>
          <p className="text-xs text-[#b6b4ae] leading-relaxed">
            {meta.description}
          </p>
        </div>
      ) : (
        <div
          className={`overflow-hidden border border-[rgba(244,241,234,0.16)] bg-[#0a0a0b] ${
            tab === 'twitter' ? 'rounded-2xl' : 'rounded-xl'
          }`}
          data-testid={`meta-preview-${tab}`}
        >
          <div className="aspect-[1.91/1] w-full bg-[#131419] border-b border-[rgba(244,241,234,0.1)] relative overflow-hidden flex items-center justify-center">
            {visualPreviewImage ? (
              <img
                src={visualPreviewImage}
                alt={meta.title}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center bg-[radial-gradient(circle_at_30%_30%,rgba(232,236,246,0.14),transparent_60%),radial-gradient(circle_at_75%_75%,rgba(244,241,234,0.09),transparent_60%)]">
                <span className="font-['IBM_Plex_Mono',monospace] text-[10px] uppercase tracking-[0.18em] text-[#8d8b86] mb-2">
                  {meta.siteName}
                </span>
                <span className="text-xl md:text-2xl font-medium tracking-tight text-[#f4f1ea] max-w-md">
                  {meta.title}
                </span>
              </div>
            )}
            {tab === 'twitter' && (
              <span className="absolute bottom-2.5 left-3 rounded bg-black/75 px-2 py-0.5 font-['IBM_Plex_Mono',monospace] text-[10px] text-[#f4f1ea]">
                {host}
              </span>
            )}
          </div>
          <div className="p-4 space-y-1">
            {tab === 'opengraph' && (
              <div className="font-['IBM_Plex_Mono',monospace] text-[10.5px] uppercase tracking-wider text-[#8d8b86] truncate">
                {host}
              </div>
            )}
            <div className="text-sm font-medium text-[#f4f1ea] leading-snug">
              {meta.title}
            </div>
            <p className="text-xs text-[#8d8b86] leading-relaxed line-clamp-2">
              {meta.description}
            </p>
          </div>
        </div>
      )}

      {/* Character Length Indicators & Copyable Tag Output */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-['IBM_Plex_Mono',monospace] text-[#8d8b86]">
        <div className="flex flex-wrap items-center gap-3">
          <span>Title: {meta.title.length} chars</span>
          <span>·</span>
          <span>Description: {meta.description.length} chars</span>
          <span>·</span>
          <span>
            {meta.imageUrl
              ? 'Preview image attached'
              : visualPreviewImage
                ? 'Cloud preview attached'
                : 'No custom image uploaded yet'}
          </span>
        </div>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 h-7 px-3 rounded-full border border-[rgba(244,241,234,0.28)] text-[#f4f1ea] hover:bg-[#f4f1ea] hover:text-[#0a0a0b] transition-colors"
        >
          {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
          {copied ? 'Copied' : 'Copy Meta Tags'}
        </button>
      </div>

      <pre
        aria-label="Generated OpenGraph and Twitter meta tags"
        className="rounded-lg border border-[rgba(244,241,234,0.12)] bg-[#0a0a0b] p-3.5 text-[11px] leading-relaxed font-['IBM_Plex_Mono',monospace] text-[#c7c4bc] overflow-x-auto whitespace-pre-wrap break-all"
      >
        {metaHtml}
      </pre>
    </section>
  );
}
