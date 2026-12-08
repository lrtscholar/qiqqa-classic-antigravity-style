// Sends a figure (Calc chart, forest plot, funnel plot) to Impress as a new figure slide in one click.
import type { OfficeStatsPersistedState, SlideItem } from './office_types';
import { uid } from './office_util';

export interface FigurePush {
  svg: string;
  title: string;
  caption: string;
}

/**
 * Adds a figure slide after the slide being edited (never overwriting an earlier figure), makes
 * it the active slide, and puts the figure on the poster. Returns the new slide's 1-based number.
 */
export function pushFigureToSlides(state: OfficeStatsPersistedState, fig: FigurePush): number {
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
  deck.poster.embeddedSvg = fig.svg;
  return at + 1;
}
