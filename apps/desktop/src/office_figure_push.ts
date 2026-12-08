// Sends a figure (Calc chart, forest plot, funnel plot) to Impress as a new figure slide in one click.
import type { OfficeStatsPersistedState, SlideItem } from './office_types';
import { uid } from './office_util';

export interface FigurePush {
  svg: string;
  title: string;
  caption: string;
}

export interface FigurePushResult {
  /** The new slide's 1-based number. */
  slide: number;
  /** True when the poster had no figure and now shows this one; a poster figure is never replaced. */
  poster: boolean;
}

/**
 * Adds a figure slide after the slide being edited (never overwriting an earlier figure) and makes
 * it the active slide. The figure goes on the poster only when the poster has none yet.
 */
export function pushFigureToSlides(state: OfficeStatsPersistedState, fig: FigurePush): FigurePushResult {
  const deck = state.slides;
  const slide: SlideItem = {
    id: uid('sl'),
    layout: 'figure',
    title: fig.title,
    subtitle: '',
    bullets: [],
    rightColTitle: '',
    rightColBullets: [],
    equationTex: '',
    equationCaption: '',
    figureSvg: fig.svg,
    figureCaption: fig.caption,
    speakerNotes: '',
    targetSec: 60,
    recordedSec: 0,
  };
  const at = Math.min(deck.slides.length, Math.max(0, deck.activeSlideIndex + 1));
  deck.slides.splice(at, 0, slide);
  deck.activeSlideIndex = at;
  const poster = !deck.poster.embeddedSvg.trim();
  if (poster) deck.poster.embeddedSvg = fig.svg;
  return { slide: at + 1, poster };
}

/** Toast text for a push, saying whether the poster changed. */
export function figurePushMessage(what: string, r: FigurePushResult): string {
  return r.poster
    ? `Added ${what} to Impress as slide ${r.slide} and to the poster.`
    : `Added ${what} to Impress as slide ${r.slide}. The poster keeps its current figure.`;
}
