import React, {useEffect, useMemo, useRef} from 'react';
import {buildWhatsAppUrl, computeFloatingWhatsAppBottom} from './whatsappWidget.ts';

interface WhatsAppButtonProps {
  phone?: string;
}

export default function WhatsAppButton({phone}: WhatsAppButtonProps) {
  const anchorRef = useRef<HTMLAnchorElement | null>(null);
  const waHref = useMemo(() => buildWhatsAppUrl(phone), [phone]);

  useEffect(() => {
    if (!waHref) return;

    const updatePosition = () => {
      const el = anchorRef.current;
      if (!el) return;
      const footer = document.getElementById('site-footer');
      const baseBottomPx = window.innerWidth <= 760 ? 20 : 28;
      const footerTop = footer ? footer.getBoundingClientRect().top : null;
      const nextBottom = computeFloatingWhatsAppBottom({
        viewportHeight: window.innerHeight,
        footerTop,
        baseBottomPx,
        footerClearancePx: 16,
      });
      el.style.bottom = `${nextBottom}px`;
    };

    updatePosition();
    window.addEventListener('scroll', updatePosition, {passive: true});
    window.addEventListener('resize', updatePosition);
    return () => {
      window.removeEventListener('scroll', updatePosition);
      window.removeEventListener('resize', updatePosition);
    };
  }, [waHref]);

  if (!waHref) return null;

  return (
    <a
      ref={anchorRef}
      id="whatsapp-fab"
      href={waHref}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Chat on WhatsApp"
      title="Chat on WhatsApp"
      className="fixed right-4 md:right-8 bottom-7 z-40 inline-flex items-center justify-center w-11 h-11 md:w-12 md:h-12 rounded-full bg-[#25D366] text-white border border-white/25 shadow-[0_10px_28px_rgba(0,0,0,0.48)] hover:bg-[#20bd5a] hover:scale-105 active:scale-95 transition-[transform,background-color] duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#f4f1ea]"
    >
      <svg
        viewBox="0 0 32 32"
        className="w-6 h-6 fill-current"
        aria-hidden="true"
      >
        <path d="M16.004 3.2c-7.06 0-12.804 5.744-12.804 12.804 0 2.256.59 4.458 1.71 6.398L3.1 28.99l6.74-1.768a12.74 12.74 0 0 0 6.164 1.586h.006c7.058 0 12.802-5.744 12.802-12.804S23.064 3.2 16.004 3.2zm7.46 18.188c-.314.888-1.832 1.698-2.55 1.804-.65.098-1.472.14-2.376-.148-.548-.174-1.25-.406-2.15-.794-3.784-1.634-6.256-5.448-6.444-5.7-.188-.252-1.538-2.046-1.538-3.904 0-1.858.972-2.77 1.318-3.148.346-.378.754-.472 1.006-.472.252 0 .504.002.724.014.232.012.544-.088.852.65.314.756 1.07 2.61 1.164 2.798.094.188.156.408.032.66-.126.252-.188.408-.378.628-.188.22-.396.492-.566.66-.188.188-.384.392-.166.77.22.378.976 1.61 2.094 2.606 1.438 1.282 2.65 1.68 3.028 1.868.378.188.598.158.818-.094.22-.252.944-1.102 1.196-1.48.252-.378.504-.314.85-.188.346.126 2.202 1.038 2.58 1.226.378.188.628.282.722.44.094.158.094.914-.22 1.802z" />
      </svg>
    </a>
  );
}
