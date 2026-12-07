// 1-for-1 Clean-Sheet Port of Classic Qiqqa Subsystems:
// 1. Qiqqa InCite (`InCiteControl.xaml` + `PopupInCiteControl.xaml` + `ClusterEditorControl.xaml` + `CSLEditorControl.xaml`)
// 2. Qiqqa BibTeX Sniffer (`GoogleBibTexSnifferControl.xaml`, Ctrl+B)
// 3. Qiqqa Web Browser & 12 Scholarly Searchers (`WebBrowserHostControl.xaml` + `WebSearcherPreferenceControl.xaml`)
// 4. Qiqqa Annotation Report Options & Viewer (`AnnotationReportOptionsWindow.xaml`)
// 5. Qiqqa SpeedRead (`SpeedReadControl.xaml` — #FFFFEE cream RSVP with WPM/CPM & 1..9 font sizes)
// 6. Qiqqa Configuration (`ConfigurationControl.xaml`, Shift+F1 — all 9 Classic sections + CPU Model Packs & Daemons)
//
// Each subsystem lives in its own module; this file re-exports them so existing imports keep working.

export { crossrefItemToCandidate, type ScholarlySniffCandidate } from './crossref_core';
export * from './qiqqa_incite';
export * from './qiqqa_sniffer';
export * from './qiqqa_web_browser';
export * from './qiqqa_annotation_report';
export * from './qiqqa_speed_read';
export * from './qiqqa_configuration';
