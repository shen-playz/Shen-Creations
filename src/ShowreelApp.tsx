import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {ArrowLeft, ArrowUpRight, Film, Globe, Play, Snowflake} from 'lucide-react';
import ChristmasSnow from './ChristmasSnow.tsx';
import {readStoredSnowEnabled} from './christmasSnowCanvas.ts';
import {
  buildGmailComposeUrl,
  createDefaultPortfolio,
  DEFAULT_CONTACT,
  extractYouTubeId,
  PortfolioData,
  PortfolioReel,
  sanitizeLinkUrl,
} from './portfolioConfig.ts';
import {loadAdminVault} from './adminVault.ts';
import {
  fetchCloudPortfolio,
  hasCloudQuotaBackoff,
  readCachedCloudPortfolio,
} from './portfolioCloud.ts';
import {sanitizeClientDisplayUrl} from './portfolioCloudHelpers.ts';
import {subscribePortfolioUpdates} from './portfolioSyncBus.ts';
import {hydratePortfolioFromVault, isPortfolioAtFactoryDefaults} from './vaultSync.ts';
import {getReelGridClasses, getVisibleReels} from './showreelLayout.ts';
import ShowreelTranslatorModal from './ShowreelTranslatorModal.tsx';
import {getLanguageMeta} from './translatorConfig.ts';
import WhatsAppButton from './WhatsAppButton.tsx';

function BrandLogo({portfolio, small = false}: {portfolio: PortfolioData; small?: boolean}) {
  const customSrc = sanitizeClientDisplayUrl(portfolio.brandLogo?.src);
  const isCustomLogo = Boolean(portfolio.brandLogo?.custom);
  const hasCustom = Boolean(isCustomLogo && customSrc);
  const label = (portfolio.fields.logo || '').trim();

  return (
    <span className="inline-flex items-center gap-2.5 min-w-0">
      {hasCustom ? (
        <img
          src={customSrc}
          alt={label || 'Brand logo'}
          className={`${small ? 'h-[22px] max-w-[140px]' : 'h-[26px] max-w-[160px]'} w-auto object-contain shrink-0`}
        />
      ) : !isCustomLogo ? (
        <svg
          viewBox="0 0 22 18"
          className={`${small ? 'w-[19px] h-[15px]' : 'w-[22px] h-[18px]'} fill-[#f4f1ea] shrink-0`}
          aria-hidden="true"
        >
          <path d="M11 0l11 18h-6.2L11 9.6 6.2 18H0z" />
        </svg>
      ) : null}
      {label.length > 0 && (
        <span
          className={`${
            small ? 'text-[16px]' : 'text-[19px]'
          } font-semibold tracking-[0.09em] text-[#f4f1ea] whitespace-nowrap truncate`}
        >
          {label}
        </span>
      )}
    </span>
  );
}

function ReelCard({
  reel,
  index,
  cardClass,
}: {
  reel: PortfolioReel;
  index: number;
  cardClass: string;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const ytId = useMemo(() => extractYouTubeId(reel.youtubeUrl), [reel.youtubeUrl]);
  const cleanThumb = sanitizeClientDisplayUrl(reel.thumbnailSrc);
  const fallbackThumb = ytId ? `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg` : '';
  const displayThumb = cleanThumb || fallbackThumb;
  const href = sanitizeLinkUrl(reel.youtubeUrl);
  const hasLink = href !== '#';
  const indexLabel = String(index + 1).padStart(2, '0');
  const titleText = (reel.title || '').trim() || `Showreel ${indexLabel}`;
  const captionText = (reel.caption || '').trim();

  const innerContent = (
    <article className="group h-full flex flex-col">
      <div className="relative aspect-video w-full overflow-hidden rounded-xl border border-[rgba(244,241,234,0.14)] bg-[#111216] transition-colors duration-200 group-hover:border-[rgba(244,241,234,0.45)]">
        {displayThumb && !imgFailed ? (
          <img
            src={displayThumb}
            alt={titleText}
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03]"
          />
        ) : (
          <div className="h-full w-full flex flex-col items-center justify-center p-6 text-center bg-[radial-gradient(circle_at_30%_30%,rgba(232,236,246,0.12),transparent_62%),radial-gradient(circle_at_75%_75%,rgba(244,241,234,0.08),transparent_62%)]">
            <Film className="w-6 h-6 text-[#8d8b86] mb-2" aria-hidden="true" />
            <span className="text-sm font-medium tracking-tight text-[#f4f1ea]">{titleText}</span>
          </div>
        )}

        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/55 via-black/5 to-transparent opacity-60 transition-opacity duration-200 group-hover:opacity-85"
        />

        {hasLink && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-0 scale-95 transition-all duration-200 group-hover:opacity-100 group-hover:scale-100"
          >
            <span className="inline-flex h-12 w-12 items-center justify-center rounded-full border border-[rgba(244,241,234,0.65)] bg-[#0a0a0b]/80 text-[#f4f1ea] backdrop-blur-sm">
              <Play className="w-4 h-4 fill-current ml-0.5" />
            </span>
          </div>
        )}
      </div>

      <div className="pt-3.5 flex items-baseline justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-2.5 text-[11px] font-['IBM_Plex_Mono',monospace] tracking-[0.06em] text-[#8d8b86] tabular-nums">
            <span>{indexLabel}</span>
            {captionText && (
              <>
                <span aria-hidden="true">·</span>
                <span className="truncate">{captionText}</span>
              </>
            )}
          </div>
          <h2 className="text-base md:text-lg font-medium tracking-tight text-[#f4f1ea] truncate transition-opacity duration-200 group-hover:opacity-80">
            {titleText}
          </h2>
        </div>

        {hasLink && (
          <span className="shrink-0 inline-flex items-center gap-1 font-['IBM_Plex_Mono',monospace] text-[10.5px] uppercase tracking-[0.08em] text-[#8d8b86] transition-colors duration-200 group-hover:text-[#f4f1ea]">
            YouTube
            <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
          </span>
        )}
      </div>
    </article>
  );

  if (hasLink) {
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className={`${cardClass} block focus:outline-none focus-visible:ring-2 focus-visible:ring-[#f4f1ea] rounded-xl`}
        aria-label={`Watch ${titleText} on YouTube`}
      >
        {innerContent}
      </a>
    );
  }

  return <div className={cardClass}>{innerContent}</div>;
}

export default function ShowreelApp() {
  const [portfolio, setPortfolio] = useState<PortfolioData | null>(null);
  const [translatorOpen, setTranslatorOpen] = useState(false);
  const [activeLangCode, setActiveLangCode] = useState('');
  const [translatedMap, setTranslatedMap] = useState<Record<string, string> | null>(null);
  const [snowEnabled, setSnowEnabled] = useState<boolean>(() => readStoredSnowEnabled());

  useEffect(() => {
    let active = true;
    let checkedCloud = false;
    const applyState = (data: PortfolioData) => {
      if (!active) return;
      setPortfolio(data);
      const brand = (data.fields?.logo || '').trim();
      const label = (data.fields?.showreel || 'Showreel').trim() || 'Showreel';
      document.title = brand ? `${brand} — ${label}` : label;
    };

    const loadShowreel = async () => {
      const vaultPromise = loadAdminVault().catch(() => null);
      const localData = await fetch('/api/portfolio', {cache: 'no-store'})
        .then(res => (res.ok ? (res.json() as Promise<PortfolioData>) : null))
        .catch(() => null);
      if (!active) return;

      let resolvedData: PortfolioData | null = localData;
      if (!resolvedData || isPortfolioAtFactoryDefaults(resolvedData)) {
        const vault = await vaultPromise;
        const vaultPortfolio = hydratePortfolioFromVault(vault);
        if (vaultPortfolio) {
          resolvedData = vaultPortfolio;
        } else {
          const cached = await readCachedCloudPortfolio().catch(() => null);
          if (cached?.portfolio && !isPortfolioAtFactoryDefaults(cached.portfolio)) {
            resolvedData = cached.portfolio;
          } else if (!hasCloudQuotaBackoff() && !checkedCloud) {
            checkedCloud = true;
            const cloudRes = await fetchCloudPortfolio({forceRefresh: false}).catch(() => null);
            if (cloudRes?.portfolio && !isPortfolioAtFactoryDefaults(cloudRes.portfolio)) {
              resolvedData = cloudRes.portfolio;
            }
          }
        }
      }
      if (!active) return;
      applyState(resolvedData || createDefaultPortfolio());
    };

    void loadShowreel();
    const unsub = subscribePortfolioUpdates(() => {
      void loadShowreel();
    });

    return () => {
      active = false;
      unsub();
    };
  }, []);

  const visibleReels = useMemo(
    () => (portfolio ? getVisibleReels(portfolio.reels) : []),
    [portfolio],
  );
  const layout = useMemo(() => getReelGridClasses(visibleReels.length), [visibleReels.length]);

  const getSourceTexts = useCallback(() => {
    if (!portfolio) return {};
    const texts: Record<string, string> = {
      talk: (portfolio.fields.talk || "LET'S TALK").trim(),
      showreel: (portfolio.fields.showreel || 'VIEW SHOWREEL').trim(),
      botp: (
        portfolio.fields.botp ||
        'Concepts, explorations and visual films selected openly from our recent studio direction.'
      ).trim(),
      heading: 'Motion & Film Archive',
      portfolio_btn: 'Portfolio',
      portfolio_home: 'Portfolio Home',
      back_to_top: 'Back to Top ↑',
      nav_heading: 'Navigation',
      contact_heading: 'Contact',
      connect_heading: 'Connect',
      cat1: (portfolio.fields.cat1 || '').trim(),
      cat2: (portfolio.fields.cat2 || '').trim(),
      cat3: (portfolio.fields.cat3 || '').trim(),
      cat4: (portfolio.fields.cat4 || '').trim(),
    };
    visibleReels.forEach(reel => {
      if (reel.title?.trim()) texts[`reel_title_${reel.slot}`] = reel.title.trim();
      if (reel.caption?.trim()) texts[`reel_cap_${reel.slot}`] = reel.caption.trim();
    });
    return texts;
  }, [portfolio, visibleReels]);

  const translatedVisibleReels = useMemo(() => {
    if (!translatedMap) return visibleReels;
    return visibleReels.map(reel => ({
      ...reel,
      title: translatedMap[`reel_title_${reel.slot}`] ?? reel.title,
      caption: translatedMap[`reel_cap_${reel.slot}`] ?? reel.caption,
    }));
  }, [visibleReels, translatedMap]);

  if (!portfolio) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#0a0a0b] text-[#f4f1ea] font-['Inter_Tight',system-ui,sans-serif] relative overflow-x-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
        >
          <div className="absolute -left-[22vw] -top-[18vh] w-[90vmax] h-[90vmax] rounded-full bg-[radial-gradient(circle,rgba(232,236,246,0.11)_0%,rgba(126,132,150,0.04)_38%,rgba(10,10,11,0)_70%)]" />
          <div className="absolute -right-[20vw] top-[28vh] w-[85vmax] h-[85vmax] rounded-full bg-[radial-gradient(circle,rgba(244,241,234,0.08)_0%,rgba(106,108,118,0.03)_38%,rgba(10,10,11,0)_70%)]" />
        </div>
        <p className="relative z-10 font-['IBM_Plex_Mono',monospace] text-xs uppercase tracking-widest text-[#8d8b86]">
          Loading reels...
        </p>
      </div>
    );
  }

  const contact = portfolio.contact || DEFAULT_CONTACT;
  const email = (contact.email || '').trim();
  const gmailHref = buildGmailComposeUrl(email);
  const talkHref = sanitizeLinkUrl(portfolio.links?.talkUrl);
  const phone = (contact.phone || '').trim();
  const activeLangMeta = activeLangCode ? getLanguageMeta(activeLangCode) : null;
  const tr = (key: string, fallback: string) =>
    translatedMap && typeof translatedMap[key] === 'string' ? translatedMap[key] : fallback;

  return (
    <div className="min-h-screen flex flex-col bg-[#0a0a0b] text-[#f4f1ea] font-['Inter_Tight',system-ui,sans-serif] relative overflow-x-hidden">
      {/* Ambient backdrop matching homepage atmosphere */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
      >
        <div className="absolute -left-[22vw] -top-[18vh] w-[90vmax] h-[90vmax] rounded-full bg-[radial-gradient(circle,rgba(232,236,246,0.11)_0%,rgba(126,132,150,0.04)_38%,rgba(10,10,11,0)_70%)]" />
        <div className="absolute -right-[20vw] top-[28vh] w-[85vmax] h-[85vmax] rounded-full bg-[radial-gradient(circle,rgba(244,241,234,0.08)_0%,rgba(106,108,118,0.03)_38%,rgba(10,10,11,0)_70%)]" />
      </div>

      {/* Top Navigation */}
      <header className="relative z-10 w-full max-w-[1440px] mx-auto px-3.5 sm:px-5 md:px-8 h-16 sm:h-20 flex items-center justify-between gap-2 sm:gap-6 border-b border-[rgba(244,241,234,0.1)]">
        <a
          href="/"
          className="min-w-0 flex-1 inline-flex items-center hover:opacity-85 transition-opacity focus:outline-none focus-visible:ring-2 focus-visible:ring-[#f4f1ea] rounded"
          aria-label="Back to Portfolio Home"
        >
          <BrandLogo portfolio={portfolio} />
        </a>

        <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setTranslatorOpen(true)}
            aria-expanded={translatorOpen}
            aria-label="Open language translator"
            className="inline-flex items-center gap-1.5 h-8 px-2.5 sm:px-3.5 rounded-full border border-[rgba(244,241,234,0.45)] text-[10.5px] sm:text-xs font-medium tracking-[0.06em] whitespace-nowrap hover:bg-[#f4f1ea] hover:text-[#0a0a0b] transition-colors"
          >
            <Globe className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{activeLangMeta ? activeLangMeta.shortCode : 'EN'}</span>
          </button>
          <a
            href="/"
            className="inline-flex items-center gap-1.5 sm:gap-2 h-8 px-2.5 sm:px-4 rounded-full border border-[rgba(244,241,234,0.35)] text-[10.5px] sm:text-xs font-medium tracking-[0.06em] whitespace-nowrap hover:bg-[#f4f1ea] hover:text-[#0a0a0b] transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            {tr('portfolio_btn', 'Portfolio')}
          </a>
          <a
            href={talkHref === '#' ? '#site-footer' : talkHref}
            target={talkHref.startsWith('http') ? '_blank' : undefined}
            rel={talkHref.startsWith('http') ? 'noopener noreferrer' : undefined}
            className="inline-flex items-center gap-1.5 sm:gap-2 h-8 px-2.5 sm:px-4 rounded-full border border-[rgba(244,241,234,0.55)] text-[10.5px] sm:text-xs font-medium tracking-[0.06em] whitespace-nowrap hover:bg-[#f4f1ea] hover:text-[#0a0a0b] hover:border-[#f4f1ea] transition-colors"
          >
            {tr('talk', portfolio.fields.talk || "LET'S TALK")}
          </a>
        </div>
      </header>

      {/* Main Content */}
      <main className="relative z-10 flex-1 w-full max-w-[1440px] mx-auto px-5 md:px-8 py-12 md:py-16">
        <div className="max-w-3xl mx-auto text-center space-y-4 mb-12 md:mb-16">
          <p className="font-['IBM_Plex_Mono',monospace] text-[11px] uppercase tracking-[0.14em] text-[#8d8b86]">
            {tr('showreel', portfolio.fields.showreel || 'VIEW SHOWREEL')}
            {visibleReels.length > 0 && ` · ${String(visibleReels.length).padStart(2, '0')} Selected`}
          </p>
          <h1 className="text-3xl sm:text-5xl md:text-6xl font-normal tracking-[-0.04em] leading-[1.02] text-[#f4f1ea]">
            {tr('heading', 'Motion & Film Archive')}
          </h1>
          <p className="text-sm md:text-base text-[#8d8b86] max-w-xl mx-auto leading-relaxed">
            {tr(
              'botp',
              portfolio.fields.botp ||
                'Concepts, explorations and visual films selected openly from our recent studio direction.',
            )}
          </p>
        </div>

        {visibleReels.length === 0 ? (
          <div className="max-w-xl mx-auto rounded-xl border border-[rgba(244,241,234,0.14)] bg-[#101013] p-10 text-center space-y-4">
            <Film className="w-7 h-7 mx-auto text-[#8d8b86]" aria-hidden="true" />
            <h2 className="text-lg font-medium tracking-tight text-[#f4f1ea]">
              No showreel videos published yet
            </h2>
            <p className="text-sm text-[#8d8b86] leading-relaxed">
              Add thumbnails and YouTube links in the portfolio backend to display selected reels here.
            </p>
            <div className="pt-2">
              <a
                href="/"
                className="inline-flex items-center gap-2 h-9 px-5 rounded-full border border-[rgba(244,241,234,0.35)] text-xs font-medium tracking-[0.06em] hover:bg-[#f4f1ea] hover:text-[#0a0a0b] transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                Return to Portfolio
              </a>
            </div>
          </div>
        ) : (
          <section aria-label="Showreel Videos" className={layout.containerClass}>
            {translatedVisibleReels.map((reel, idx) => (
              <ReelCard
                key={reel.slot}
                reel={reel}
                index={idx}
                cardClass={layout.cardClass}
              />
            ))}
          </section>
        )}
      </main>

      {/* Synced Site Footer */}
      <footer
        id="site-footer"
        aria-label="Bottom Navigation and Contact Details"
        className="relative z-10 bg-[#08080a] border-t border-[rgba(244,241,234,0.14)] px-5 md:px-8 pt-11 pb-7 before:content-[''] before:pointer-events-none before:absolute before:left-0 before:right-0 before:-top-px before:h-px before:bg-[linear-gradient(90deg,transparent_4%,rgba(220,234,255,0.32)_30%,rgba(244,241,234,0.42)_50%,rgba(220,234,255,0.32)_70%,transparent_96%)]"
      >
        <div className="max-w-[1376px] mx-auto grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[1.3fr_1fr_1.2fr_1fr] gap-8 items-start">
          <div className="space-y-3">
            <a href="/" className="inline-flex items-center">
              <BrandLogo portfolio={portfolio} small />
            </a>
            <p className="text-[13px] leading-relaxed text-[#8d8b86] max-w-[28ch]">
              {tr('botp', portfolio.fields.botp)}
            </p>
          </div>

          <nav aria-label="Footer Navigation" className="space-y-2.5">
            <h2 className="font-['IBM_Plex_Mono',monospace] text-[10.5px] uppercase tracking-[0.1em] text-[#8d8b86]">
              {tr('nav_heading', 'Navigation')}
            </h2>
            <div className="flex flex-col gap-2 items-start text-[13.5px]">
              <a href="/" className="hover:opacity-65 transition-opacity">
                {tr('portfolio_home', 'Portfolio Home')}
              </a>
              <button
                type="button"
                onClick={() => window.scrollTo({top: 0, behavior: 'smooth'})}
                className="hover:opacity-65 transition-opacity"
              >
                {tr('back_to_top', 'Back to Top ↑')}
              </button>
              <a
                href={talkHref}
                target={talkHref.startsWith('http') ? '_blank' : undefined}
                rel={talkHref.startsWith('http') ? 'noopener noreferrer' : undefined}
                className="hover:opacity-65 transition-opacity"
              >
                {tr('talk', portfolio.fields.talk || "LET'S TALK")}
              </a>
            </div>
          </nav>

          <div className="space-y-2.5">
            <h2 className="font-['IBM_Plex_Mono',monospace] text-[10.5px] uppercase tracking-[0.1em] text-[#8d8b86]">
              {tr('contact_heading', 'Contact')}
            </h2>
            <div className="flex flex-col gap-2 items-start text-[13.5px]">
              {email && (
                <a
                  href={gmailHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:opacity-65 transition-opacity"
                >
                  {email}
                </a>
              )}
              {phone && (
                <a
                  href={`tel:${phone.replace(/[^\d+]/g, '')}`}
                  className="hover:opacity-65 transition-opacity"
                >
                  {phone}
                </a>
              )}
              {contact.location && (
                <span className="text-[13px] text-[#8d8b86]">{contact.location}</span>
              )}
            </div>
          </div>

          <div className="space-y-2.5">
            <h2 className="font-['IBM_Plex_Mono',monospace] text-[10.5px] uppercase tracking-[0.1em] text-[#8d8b86]">
              {tr('connect_heading', 'Connect')}
            </h2>
            <div className="flex flex-col gap-2 items-start text-[13.5px]">
              {(
                [
                  {label: contact.social1Label, url: contact.social1Url},
                  {label: contact.social2Label, url: contact.social2Url},
                  {label: contact.social3Label, url: contact.social3Url},
                ] as const
              )
                .filter(s => s.label && s.label.trim().length > 0)
                .map((s, idx) => {
                  const href = sanitizeLinkUrl(s.url);
                  return (
                    <a
                      key={idx}
                      href={href}
                      target={href.startsWith('http') ? '_blank' : undefined}
                      rel={href.startsWith('http') ? 'noopener noreferrer' : undefined}
                      className="hover:opacity-65 transition-opacity"
                    >
                      {s.label}
                    </a>
                  );
                })}
            </div>
          </div>
        </div>

        <div className="max-w-[1376px] mx-auto mt-8 pt-4 border-t border-[rgba(244,241,234,0.14)] flex flex-wrap items-center justify-between gap-3 font-['IBM_Plex_Mono',monospace] text-[11px] tracking-[0.05em] text-[#8d8b86]">
          <span>{contact.copyright}</span>
          <div className="flex flex-wrap items-center gap-3.5">
            <span>
              {tr('cat1', portfolio.fields.cat1)} / {tr('cat2', portfolio.fields.cat2)} /{' '}
              {tr('cat3', portfolio.fields.cat3)} / {tr('cat4', portfolio.fields.cat4)}
            </span>
            <button
              type="button"
              id="snow-toggle"
              onClick={() => setSnowEnabled(prev => !prev)}
              aria-pressed={snowEnabled}
              aria-label="Toggle Christmas snowfall"
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10.5px] leading-none uppercase tracking-[0.06em] whitespace-nowrap transition-colors ${
                snowEnabled
                  ? 'border-[rgba(244,241,234,0.22)] text-[#f4f1ea] hover:border-[rgba(244,241,234,0.55)] hover:bg-[rgba(244,241,234,0.08)]'
                  : 'border-[rgba(244,241,234,0.14)] text-[#8d8b86] hover:border-[rgba(244,241,234,0.4)] hover:text-[#f4f1ea]'
              }`}
            >
              <Snowflake className="w-[11px] h-[11px] shrink-0" aria-hidden="true" />
              <span>{snowEnabled ? 'Snow: On' : 'Snow: Off'}</span>
            </button>
          </div>
        </div>
      </footer>

      <ShowreelTranslatorModal
        open={translatorOpen}
        activeLanguageCode={activeLangCode}
        onClose={() => setTranslatorOpen(false)}
        getSourceTexts={getSourceTexts}
        onApplyTranslations={(translations, langCode) => {
          setTranslatedMap(translations);
          setActiveLangCode(langCode);
        }}
        onResetOriginal={() => {
          setTranslatedMap(null);
          setActiveLangCode('');
        }}
      />

      <ChristmasSnow enabled={snowEnabled} />
      <WhatsAppButton phone={phone} />
    </div>
  );
}
