import {isReelFilled, type PortfolioReel} from './portfolioConfig.ts';

export interface ReelGridClasses {
  containerClass: string;
  cardClass: string;
  columnsDesktop: number;
}

export function getVisibleReels(reels: PortfolioReel[] | undefined | null): PortfolioReel[] {
  if (!Array.isArray(reels)) return [];
  return reels.filter(r => isReelFilled(r));
}

export function getReelGridClasses(count: number): ReelGridClasses {
  if (count <= 1) {
    return {
      containerClass: 'mx-auto grid max-w-3xl grid-cols-1 gap-7',
      cardClass: 'w-full',
      columnsDesktop: 1,
    };
  }
  if (count === 2) {
    return {
      containerClass: 'mx-auto grid max-w-5xl grid-cols-1 md:grid-cols-2 gap-6',
      cardClass: 'w-full',
      columnsDesktop: 2,
    };
  }
  if (count === 3) {
    return {
      containerClass: 'mx-auto grid max-w-6xl grid-cols-1 md:grid-cols-3 gap-6',
      cardClass: 'w-full',
      columnsDesktop: 3,
    };
  }
  if (count === 4) {
    return {
      containerClass: 'mx-auto grid max-w-5xl grid-cols-1 md:grid-cols-2 gap-6',
      cardClass: 'w-full',
      columnsDesktop: 2,
    };
  }
  if (count <= 6) {
    return {
      containerClass: 'mx-auto flex max-w-6xl flex-wrap justify-center gap-6',
      cardClass: 'w-full md:w-[calc(50%-0.75rem)] lg:w-[calc(33.333%-1rem)]',
      columnsDesktop: 3,
    };
  }
  return {
    containerClass: 'mx-auto flex max-w-7xl flex-wrap justify-center gap-6',
    cardClass: 'w-full sm:w-[calc(50%-0.75rem)] lg:w-[calc(25%-1.125rem)]',
    columnsDesktop: 4,
  };
}
