import { defineConfig } from 'vite';

export default defineConfig({
  clearScreen: false,
  server: {
    port: 5173,
    strictPort: true,
  },
  build: {
    target: 'es2022',
    minify: 'esbuild',
    sourcemap: false,
    rollupOptions: {
      output: {
        // Vendor libraries and the statically-imported shell are split into cache-friendly chunks
        // (all < 500 kB); heavy suites stay behind dynamic import() in suite_loader.ts.
        manualChunks(id) {
          const n = id.replace(/\\/g, '/');
          if (n.includes('/node_modules/')) {
            // Base layer (no imports from the extension layer) avoids circular chunk initialisation.
            if (/\/(@codemirror\/(state|view|language)|@lezer\/(common|highlight)|style-mod|w3c-keyname|crelt|@marijn)\//.test(n))
              return 'cm-base';
            if (n.includes('/@codemirror/') || n.includes('/codemirror/') || n.includes('/@lezer/')) return 'cm-ext';
            if (n.includes('/katex/')) return 'katex';
            if (n.includes('/perfect-freehand/')) return 'ink';
            if (n.includes('/pdfjs-dist/')) return 'pdfjs';
            return undefined;
          }
          const m = n.match(/\/src\/([a-z0-9_]+)\.ts$/);
          if (!m) return undefined;
          const mod = m[1];
          // Layered so every chunk only imports from layers below it (no circular chunks).
          const layers: [string, string[]][] = [
            // Text offsets and citation scanning are pure functions used by both editors.
            ['shell-text', ['writing_markers', 'writing_changes', 'writing_ranges', 'writing_citations']],
            ['shell-core', ['bridge', 'native_document_writes', 'open_external', 'sample_library', 'doi_url', 'reader_evidence', 'desktop_step', 'copy_text', 'local_store', 'new_id', 'home_counts', 'deep_ocr_core', 'deep_ocr', 'icons', 'data', 'settings', 'html_util', 'style_sheets', 'ui_modal', 'qiqqa_widgets', 'synthetic_pdf', 'theme_and_layout', 'theme_palettes', 'theme_gallery', 'theme_skin', 'theme_appearance',
              'sidebar_layouts', 'adaptive_sidebar_stage', 'quick_appearance_drawer', 'theme_picker', 'a11y_contrast', 'svg_text_scale', 'crossref_core', 'citation_format',
              'pdf_reader', 'epub_reader', 'ink', 'discovery', 'scroll_cue',
              'qiqqa_widgets_core', 'qiqqa_lucene_help', 'qiqqa_doc_extra', 'source_metadata', 'doc_extra_store', 'local_revision_lock', 'qiqqa_annotation_editor', 'qiqqa_doc_metadata_panel', 'qiqqa_doc_metadata_html',
              'qiqqa_doc_metadata_preview', 'qiqqa_catalog_panels', 'office_models',
              'date_local', 'synthetic_pdf_core', 'fit_textarea', 'citation_link', 'citation_keys', 'weekly_activity', 'drag_mime',
              'reader_clip_events', 'reader_view_core', 'reader_ref_index', 'reader_equation_core',
              'bib_formats', 'scholarly_fetch', 'citekey_pattern', 'identifier_core', 'library_dupes_core', 'library_view_prefs',
              'suite_loader', 'notion_db_merge', 'year_heatmap', 'home_card_layout', 'home_card_drag', 'home_todo_sync', 'home_hub_panels',
              'browser_catalog', 'home_pro_util', 'native_close', 'writing_recovery', 'writing_versions', 'writing_store_lock',
              'writing_bindings', 'note_sources', 'literature_source', 'word_citation_plan', 'word_citations', 'word_transfer', 'qiqqa_incite_state',
              'browser_library_store', 'pdf_file_details', 'scholarly_api_settings', 'metadata_resolve_core', 'web_capture', 'web_search_links',
              'csl_latex', 'csl_item', 'retraction_check', 'library_columns',
              'rename_template', 'attachment_prefs', 'browser_attachments_store', 'attachments_core', 'oa_pdf',
              'quick_search_core', 'import_merge_core']],
            ['shell-services', [
              'writing_history',
              'studio_vault_core', 'office_word_state', 'office_store_lock', 'office_file', 'office_documents', 'office_draft',
              'adv_search_core', 'library_merge_flow', 'auto_export_core', 'bib_lint_fixes_core', 'cayw_core', 'connector_hints', 'connector_proxies', 'connector_receiver_core', 'csl_formats', 'csl_items_core', 'csl_style_core', 'feed_core', 'file_rename_plan', 'fulltext_core', 'library_collections', 'library_import_core', 'library_marks', 'library_tree_keys', 'library_model_prefs', 'library_trash', 'local_api_core', 'manuscript_scan_core', 'openurl_core', 'preprint_upgrade_core', 'quick_copy_drag', 'reader_zotero_palette', 'snapshot_anchor', 'zotero_import_core', 'zotero_layout_core',
              'research_power_tools', 'home_library_reader_pro', 'suite_catalogs',
              'knowledge_store_lock', 'knowledge_memo_sources', 'focus_board', 'knowledge_db_wip',
              'matrix_store', 'matrix_authorship', 'matrix_highlights',
              'synthesis_matrix', 'matrix_column_fill', 'citation_refs_core', 'citation_refs', 'cpu_lab_model', 'cpu_lab_state', 'cpu_lab_prompts', 'discourse_ledger', 'bib_linter', 'reading_queue',
              'focus_soundscape', 'focus_playlist', 'focus_productivity', 'focus_draft_guard', 'quick_capture', 'library_pro', 'reader_pro_inspector',
              'focus_clock', 'focus_revision', 'focus_music', 'research_project', 'discovery_records', 'bundle_archive', 'research_store_lock', 'research_renames', 'submission_desk_core',
              'clip_stack_core', 'clip_stack_capture', 'clip_stack_merge', 'clip_stack_store', 'clip_stack_output', 'clip_stack_receipt',
              'clip_stack_list', 'clip_stack_view', 'clip_stack_picker', 'clip_stack_settings',
              'csl_style_store', 'csl_render', 'cite_output', 'bibliography_dialog', 'cite_settings_ui', 'auto_export', 'cayw_picker', 'cayw_answer', 'manuscript_scan_ui',
              'fulltext_search', 'feeds_store', 'feeds_panel', 'retraction_cited', 'cite_csl_bridge']],
            ['shell-office', ['office_panes', 'office_word_pane', 'office_sheet_pane', 'word_workspace', 'word_sources', 'word_review',
              'word_browser', 'word_package', 'word_xml', 'word_import', 'word_outlines', 'word_clipboard', 'office_download', 'ooxml_zip']],
            ['shell-reader', ['qiqqa_reader', 'qiqqa_reader_deep_ocr', 'qiqqa_reader_scale', 'qiqqa_reader_fit', 'qiqqa_reader_stage', 'qiqqa_reader_highlights', 'qiqqa_reader_boxes', 'qiqqa_reader_interactions', 'qiqqa_reader_epub',
              'qiqqa_reader_types', 'qiqqa_reader_nav', 'qiqqa_reader_search', 'qiqqa_reader_ocr', 'qiqqa_reader_loader', 'qiqqa_reader_tools',
              'qiqqa_expedition_core', 'qiqqa_reader_expedition', 'qiqqa_reader_menus', 'qiqqa_reader_sidebar', 'qiqqa_reader_layout', 'qiqqa_reader_keyboard', 'split_workspace', 'portal_window',
              'split_workspace_state', 'split_pane_doc', 'split_pane_note', 'split_pane_ink', 'split_pane_citnet', 'saved_reader_pdf',
              'reader_copy', 'reader_callout', 'reader_portals', 'reader_crop', 'reader_sync_scroll', 'reader_tts', 'reader_pdf_extras',
              'reader_equation', 'split_presets_core',
              'reader_annot_core', 'reader_annotation_changes', 'reader_annot_pdf_core', 'reader_annot_paint', 'reader_annot_io', 'reader_side_styles', 'reader_side_panel',
              'reader_side_pages', 'reader_side_refs', 'reader_refs_core', 'reader_translate', 'reader_retraction_banner']],
            ['shell-journals', [
              'journal_alerts', 'journal_alerts_view', 'journal_alerts_wiring', 'journal_catalog', 'journal_pool_state',
              'journal_pool_filter', 'journal_pool_sync', 'journal_pool_export', 'journal_saved_views', 'journal_radar',
              'journal_triage', 'journal_results', 'journal_pool_index', 'journal_preset_counts',
            ]],
            ['shell-views', ['qiqqa_start', 'deep_ocr_settings_ui', 'qiqqa_library', 'qiqqa_incite_sniffer_config', 'qiqqa_incite', 'qiqqa_sniffer', 'qiqqa_web_browser',
              'qiqqa_annotation_report', 'qiqqa_speed_read', 'qiqqa_configuration', 'qiqqa_discovery_modules',
              'qiqqa_start_hub_state', 'qiqqa_start_hub', 'qiqqa_start_hub_cards', 'qiqqa_start_format', 'home_todo_sync_wiring',
              'focus_panel', 'focus_goal', 'focus_tasks', 'home_quick_drafts', 'home_task_transfer',
              'qiqqa_library_filters', 'qiqqa_library_explorer', 'qiqqa_library_layout', 'qiqqa_library_toolbar',
              'qiqqa_incite_editors', 'qiqqa_incite_popup_core', 'qiqqa_incite_popup',
              'qiqqa_expedition', 'qiqqa_brainstorm', 'qiqqa_pivot', 'qiqqa_pivot_core', 'qiqqa_duplicates',
              'identifier_lookup_ui', 'library_table_view', 'library_interactions', 'library_batch_ui', 'library_smart_ui', 'library_dupes_ui', 'qiqqa_library_parity',
              'library_tree_ui', 'library_trash_ui', 'item_editor_ui', 'library_item_pane',
              'attachment_viewer', 'attachments_ui', 'fulltext_ui', 'file_rename_ui', 'file_rename_on_edit', 'files_settings_ui',
              'quick_search_ui', 'adv_search_ui', 'integration_settings_ui', 'zotero_import_ui', 'zotero_layout_ui',
              'library_item_pane_links', 'preprint_upgrade_ui']],
            // The illustrated room is optional. Only its launcher belongs in the Home chunk.
            ['shell-room', ['focus_room', 'focus_scene', 'focus_insights', 'focus_room_music']],
            // Opened on demand by Home. Keep the atlas, explorer and editor out of the boot path.
            ['shell-research', ['bundle_reader', 'research_studio', 'research_shared', 'research_dialogs', 'research_dashboard',
              'research_atlas_core', 'research_atlas', 'research_charts', 'research_timeline_core', 'research_timeline', 'research_flow', 'research_topics', 'research_topics_core',
              'research_brief', 'research_brief_core', 'research_brief_links', 'research_guide', 'research_guide_core',
              'research_map', 'research_map_core', 'research_recovery', 'research_evidence', 'research_ideas', 'research_recall', 'research_practice',
              'research_papers_core', 'research_papers_detail', 'research_papers', 'research_writing_core', 'research_writing']],
            // Loaded with the Knowledge suite. Keep undo and snapshot validation
            // in the same dependency layer as the store that owns them.
            ['shell-discovery', ['research_discovery', 'discovery_core', 'discovery_sources', 'discovery_notebook', 'discovery_sheets']],
            ['shell-knowledge', ['fsrs6_core', 'knowledge_util', 'knowledge_sample_purge', 'knowledge_db_templates',
              'knowledge_seed', 'knowledge_snapshot', 'knowledge_changes', 'knowledge_insert_drafts', 'knowledge_state',
              'knowledge_anki_ui_state', 'knowledge_anki_rating', 'knowledge_backup', 'knowledge_graph_view']],
            // Entry-point adapters depend on views. Keep research and reading
            // callbacks here so feature chunks never import the app entry.
            ['shell-workspace', ['app_shell', 'app_state', 'qiqqa_dock_layout', 'browser_library',
              'main_doc_detail', 'main_shell_actions', 'bib_details', 'command_palette', 'main_journal_import',
              'main_journal_import_core', 'library_import', 'main_palette', 'main_paper_selection', 'main_metadata_lookup', 'metadata_lookup_ui',
              'metadata_resolve', 'pdf_text_probe', 'research_bus', 'research_bus_core', 'ui_customization', 'keymap_core',
              'ui_customization_core', 'main_zotero_layout', 'main_clip_stack', 'main_publish_view', 'main_study_views',
              'screening_core', 'screening_panel', 'review_workflow', 'review_panels', 'feature_atlas', 'main_feature_atlas', 'main_bundles',
              'main_reader_annotations', 'main_research']],
          ];
          for (const [chunk, mods] of layers) if (mods.includes(mod)) return chunk;
          return undefined;
        },
      },
    },
  },
});
