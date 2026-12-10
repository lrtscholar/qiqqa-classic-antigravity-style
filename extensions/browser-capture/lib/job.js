// Folio Studio capture: the state of one batch save, as plain JSON that the service worker
// keeps in chrome.storage after every step. Pure functions only, so a stopped and restarted
// service worker picks up where it was, and the logic is unit tested in Node.
// Written from scratch for Folio Studio (MIT OR Apache-2.0).

(function (root) {
  const FC = (root.FolioCapture = root.FolioCapture || {});

  /** Default and hard upper limit for items in one batch. */
  FC.DEFAULT_BATCH_CAP = 100;
  FC.MAX_BATCH_CAP = 500;
  /** Default pause between records: 1–2 s with jitter. */
  FC.DEFAULT_PACING = { minMs: 1000, maxMs: 2000 };
  /** Tries per item before it is left as failed. */
  FC.MAX_ATTEMPTS = 2;

  const Job = {};

  /** A new running job for the selected items (at most `cap`). */
  Job.create = function (o) {
    const cap = Math.max(1, Math.min(FC.MAX_BATCH_CAP, Number(o.cap) || FC.DEFAULT_BATCH_CAP));
    const items = (o.items || []).slice(0, cap).map((it) => ({
      key: String(it.key),
      title: String(it.title || '').slice(0, 300),
      meta: it.meta || {},
      wantPdf: !!it.wantPdf,
      state: 'queued',
      docStatus: '',
      docId: '',
      pdf: it.wantPdf ? 'todo' : 'none',
      pdfUrl: '',
      error: '',
      attempts: 0,
    }));
    const pacing = o.pacing && o.pacing.minMs >= 0 ? { minMs: o.pacing.minMs, maxMs: Math.max(o.pacing.minMs, o.pacing.maxMs) } : FC.DEFAULT_PACING;
    return {
      id: String(o.id),
      sessionId: String(o.sessionId || o.id),
      tabId: o.tabId,
      adapterId: o.adapterId,
      adapterLabel: o.adapterLabel || o.adapterId,
      pageUrl: o.pageUrl || '',
      target: o.target || { tags: [] },
      pacing,
      status: 'running',
      pauseReason: '',
      createdAt: o.now || Date.now(),
      lastStepAt: 0,
      truncated: (o.items || []).length > items.length,
      items,
    };
  };

  /**
   * What to do next: fetch and save a record, fetch its PDF, or finish. Null when the job is
   * not running.
   */
  Job.nextAction = function (job) {
    if (!job || job.status !== 'running') return null;
    const rec = job.items.findIndex((i) => i.state === 'queued');
    if (rec >= 0) return { type: 'record', index: rec };
    const pdf = job.items.findIndex((i) => i.state === 'saved');
    if (pdf >= 0) return { type: 'pdf', index: pdf };
    return { type: 'finish' };
  };

  /** Milliseconds to wait before the next request to the site. */
  Job.delayFor = function (job, now, rnd) {
    const wait = FC.jitter(job.pacing.minMs, job.pacing.maxMs, rnd);
    const since = now - (job.lastStepAt || 0);
    return Math.max(0, wait - since);
  };

  /** Records what the desktop said about a saved record ({status, docId}). */
  Job.recordSaved = function (job, index, reply) {
    const it = job.items[index];
    it.docStatus = (reply && reply.status) || 'pending';
    it.docId = (reply && reply.docId) || '';
    it.error = '';
    if (it.docStatus === 'failed') {
      it.state = 'failed';
      it.error = (reply && reply.message) || 'Folio Studio could not save this record.';
      return;
    }
    if (it.docStatus === 'duplicate') {
      it.state = 'done';
      if (it.pdf === 'todo') it.pdf = 'skipped';
      return;
    }
    it.state = it.pdf === 'todo' ? 'saved' : 'done';
  };

  /** Marks a failed attempt; the item is retried once before it is left as failed. */
  Job.recordFailed = function (job, index, message) {
    const it = job.items[index];
    it.attempts += 1;
    it.error = String(message || 'failed').slice(0, 300);
    it.state = it.attempts >= FC.MAX_ATTEMPTS ? 'failed' : 'queued';
  };

  /** Sets the PDF outcome: attached, waiting, needs-click, not-found or failed. */
  Job.pdfResult = function (job, index, outcome, extra) {
    const it = job.items[index];
    it.pdf = outcome;
    if (extra && extra.url) it.pdfUrl = extra.url;
    if (extra && extra.error) it.error = String(extra.error).slice(0, 300);
    it.state = 'done';
  };

  /** Pauses (a robot check, Folio not running, or the user pressed Pause). */
  Job.pause = function (job, reason) {
    if (job.status === 'running') {
      job.status = 'paused';
      job.pauseReason = reason || '';
    }
  };

  Job.resume = function (job) {
    if (job.status === 'paused') {
      job.status = 'running';
      job.pauseReason = '';
    }
  };

  /** Stops the job; items not yet saved are left as skipped. */
  Job.cancel = function (job) {
    if (job.status === 'done' || job.status === 'cancelled') return;
    job.status = 'cancelled';
    job.pauseReason = '';
    for (const it of job.items) {
      if (it.state === 'queued') it.state = 'skipped';
      if (it.state === 'saved') {
        it.state = 'done';
        it.pdf = 'skipped';
      }
    }
  };

  /** Queues failed items again (and runs the job). Returns how many were queued. */
  Job.retryFailed = function (job) {
    let n = 0;
    for (const it of job.items) {
      if (it.state === 'failed') {
        it.state = it.docStatus === 'saved' || it.docStatus === 'pending' ? (it.wantPdf ? 'saved' : 'done') : 'queued';
        it.attempts = 0;
        it.error = '';
        n += 1;
      } else if (it.state === 'done' && it.pdf === 'failed') {
        it.state = 'saved';
        it.pdf = 'todo';
        it.error = '';
        n += 1;
      }
    }
    if (n) {
      job.status = 'running';
      job.pauseReason = '';
    }
    return n;
  };

  /** Marks the job finished once nothing is left to do. */
  Job.finish = function (job) {
    if (job.status === 'running') job.status = 'done';
  };

  /** Copies the desktop's later view of items (pending records bound, waiting PDFs attached). */
  Job.applyProgress = function (job, progress) {
    for (const p of (progress && progress.items) || []) {
      const it = job.items.find((i) => i.key === p.key);
      if (!it) continue;
      if (p.status && it.docStatus === 'pending' && p.status !== 'pending') {
        it.docStatus = p.status;
        it.docId = p.docId || it.docId;
        if (p.status === 'failed') {
          it.state = 'failed';
          it.error = p.message || 'Folio Studio could not read this record.';
        }
      }
      if (it.pdf === 'waiting' && p.pdf === 'attached') it.pdf = 'attached';
      if (it.pdf === 'waiting' && p.pdf === 'refused') it.pdf = 'failed';
    }
  };

  /** Counts for the final summary. */
  Job.summary = function (job) {
    const s = { total: job.items.length, saved: 0, pending: 0, duplicates: 0, failed: 0, skipped: 0, pdfAttached: 0, pdfWaiting: 0, needsClick: 0, pdfMissing: 0, pdfFailed: 0, left: 0 };
    for (const it of job.items) {
      if (it.state === 'failed') s.failed += 1;
      else if (it.state === 'skipped') s.skipped += 1;
      else if (it.state === 'queued' || it.state === 'saved') s.left += 1;
      if (it.docStatus === 'saved') s.saved += 1;
      if (it.docStatus === 'pending' && it.state !== 'failed') s.pending += 1;
      if (it.docStatus === 'duplicate') s.duplicates += 1;
      if (it.pdf === 'attached') s.pdfAttached += 1;
      if (it.pdf === 'waiting') s.pdfWaiting += 1;
      if (it.pdf === 'needs-click') s.needsClick += 1;
      if (it.pdf === 'not-found') s.pdfMissing += 1;
      if (it.pdf === 'failed') s.pdfFailed += 1;
    }
    return s;
  };

  /** One line for the popup: "Saved 8 of 10 · 2 already in your library · …". */
  Job.summaryText = function (job) {
    const s = Job.summary(job);
    const parts = [`Saved ${s.saved + s.pending} of ${s.total}`];
    if (s.duplicates) parts.push(`${s.duplicates} already in your library`);
    if (s.failed) parts.push(`${s.failed} failed`);
    if (s.skipped) parts.push(`${s.skipped} skipped`);
    if (s.pdfAttached) parts.push(`${s.pdfAttached} PDF${s.pdfAttached === 1 ? '' : 's'} attached`);
    if (s.pdfWaiting) parts.push(`${s.pdfWaiting} PDF${s.pdfWaiting === 1 ? '' : 's'} being stored`);
    if (s.needsClick) parts.push(`${s.needsClick} PDF${s.needsClick === 1 ? ' needs' : 's need'} your click`);
    if (s.pdfMissing) parts.push(`${s.pdfMissing} without a PDF link`);
    if (s.pdfFailed) parts.push(`${s.pdfFailed} PDF download${s.pdfFailed === 1 ? '' : 's'} failed`);
    return parts.join(' · ');
  };

  FC.Job = Job;
})(typeof globalThis !== 'undefined' ? globalThis : self);
