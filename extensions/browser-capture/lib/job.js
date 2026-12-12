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
  /**
   * Throttling (HTTP 429, 503, or 403 without a robot check): wait twice as long after each
   * such answer in a row, from 5 s up to 60 s (with jitter, and never less than the site's
   * Retry-After), and pause the job after this many in a row. A 403 also counts as one of the
   * item's tries, so a record the user cannot open fails after `MAX_ATTEMPTS` and the rest of
   * the batch goes on. Its 403s then stop counting as throttling (the site answered, just not
   * for that record); the job pauses only after `refusedItemsPause` records in a row were refused.
   */
  FC.THROTTLE = { baseMs: 5000, maxMs: 60000, pauseAfter: 4, maxRetryAfterMs: 10 * 60000, refusedItemsPause: 3 };
  /** A snapshot goes to the last save's record only within this time after that save. */
  FC.SNAPSHOT_LINK_MS = 30 * 60000;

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
      throttles: 0,
      backoffUntil: 0,
      finishedAt: 0,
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
    return Math.max(0, wait - since, (job.backoffUntil || 0) - now);
  };

  /**
   * The site answered with a throttling status while working on item `at` ({type: 'record' |
   * 'pdf', index}). For 429/503 the item stays where it was (this is not one of its tries). A
   * 403 counts as a try of that item: after `FC.MAX_ATTEMPTS` of them the item is left as failed
   * (the user probably has no access to that one record) and the next item runs. Either way the
   * next request waits longer each time, and after `FC.THROTTLE.pauseAfter` answers in a row, or
   * a Retry-After longer than ten minutes, the job pauses with a message. Returns the wait in ms
   * (0 when paused).
   */
  Job.throttled = function (job, info, now, rnd, at) {
    const t = FC.THROTTLE;
    const status = (info && info.status) || 0;
    const retryAfterMs = Math.max(0, Number(info && info.retryAfterMs) || 0);
    job.throttles = (job.throttles || 0) + 1;
    const it = status === 403 && at ? job.items[at.index] : null;
    if (it) {
      const pdf = at.type === 'pdf';
      const tries = pdf ? (it.pdfTries = (it.pdfTries || 0) + 1) : (it.attempts = (it.attempts || 0) + 1);
      // Record and PDF-link refusals are counted apart, so a settled PDF link takes off only
      // its own 403s (not those of the record's earlier, later successful, fetch).
      const key = pdf ? 'pdfRefusals' : 'refusals';
      it[key] = (it[key] || 0) + 1;
      if (tries >= FC.MAX_ATTEMPTS) {
        const msg = `the site refused this ${pdf ? 'PDF link' : 'record'} (HTTP 403) ${tries} times; you may have no access to it`;
        if (pdf) Job.pdfResult(job, at.index, 'failed', { error: msg });
        else {
          it.state = 'failed';
          it.error = msg;
        }
        // That record is settled: its 403s no longer count towards pausing for throttling.
        // Records refused one after another do, per record.
        job.throttles = Math.max(0, job.throttles - it[key]);
        it[key] = 0;
        job.refusedInRow = (job.refusedInRow || 0) + 1;
        if (pdf) job.refusedPdfsInRow = (job.refusedPdfsInRow || 0) + 1;
        if (job.refusedInRow >= t.refusedItemsPause) {
          Job.pause(
            job,
            `The site refused ${refusedWhat(job.refusedInRow - (job.refusedPdfsInRow || 0), job.refusedPdfsInRow || 0)} in a row (HTTP 403). You may have no access to them, or the site may be blocking Folio. Folio paused so your library access is not locked. Check that you can open a record in the tab, then press Resume.`
          );
          job.backoffUntil = 0;
          return 0;
        }
        // A short wait before the next record, as after one throttling answer.
        const wait = FC.jitter(Math.round(t.baseMs / 2), t.baseMs, rnd);
        job.backoffUntil = now + wait;
        job.backoffNote = `The site refused that ${pdf ? 'PDF link' : 'record'} (HTTP 403); waiting ${Math.round(wait / 1000)} s before the next request.`;
        return wait;
      }
    }
    const what = status === 429 ? 'is limiting how fast Folio may ask (HTTP 429)' : status === 503 ? 'is overloaded or limiting requests (HTTP 503)' : status ? `refused the request (HTTP ${status})` : 'is limiting requests';
    if (job.throttles >= t.pauseAfter || retryAfterMs > t.maxRetryAfterMs) {
      const mins = retryAfterMs > 60000 ? ` It asked to wait about ${Math.ceil(retryAfterMs / 60000)} minutes.` : '';
      Job.pause(job, `The site ${what} ${job.throttles === 1 ? 'once' : `${job.throttles} times in a row`}. Folio paused so your library access is not locked.${mins} Wait a few minutes, check the site still works in the tab, then press Resume.`);
      job.backoffUntil = 0;
      return 0;
    }
    const exp = Math.min(t.maxMs, t.baseMs * 2 ** (job.throttles - 1));
    const wait = Math.max(retryAfterMs, FC.jitter(Math.round(exp / 2), exp, rnd));
    job.backoffUntil = now + wait;
    job.backoffNote = `The site ${what}; waiting ${Math.round(wait / 1000)} s before the next request.`;
    return wait;
  };

  /** "3 records", "3 PDF links" or "2 records and 1 PDF link". */
  function refusedWhat(records, pdfs) {
    const n = (count, one, many) => `${count} ${count === 1 ? one : many}`;
    const parts = [];
    if (records) parts.push(n(records, 'record', 'records'));
    if (pdfs) parts.push(n(pdfs, 'PDF link', 'PDF links'));
    return parts.join(' and ');
  }

  /** A normal answer from the site: throttling backoff starts over. */
  Job.siteAnswered = function (job) {
    job.throttles = 0;
    job.refusedInRow = 0;
    job.refusedPdfsInRow = 0;
    job.backoffUntil = 0;
    job.backoffNote = '';
  };

  /**
   * The save session and item a snapshot of `url` in tab `tabId` belongs to: the last job's
   * single item, only when that job saved this very page (address without `#`) in this tab
   * and finished less than 30 minutes ago. Null otherwise (the desktop then matches by DOI).
   */
  Job.snapshotTarget = function (job, tabId, url, now) {
    if (!job || job.tabId !== tabId || job.items.length !== 1) return null;
    if (job.status !== 'done') return null;
    const bare = (u) => String(u || '').split('#')[0];
    if (!url || bare(job.pageUrl) !== bare(url)) return null;
    const at = job.finishedAt || job.lastStepAt || 0;
    if (!at || now - at > FC.SNAPSHOT_LINK_MS) return null;
    const it = job.items[0];
    if (it.state === 'failed' || it.state === 'skipped') return null;
    return { sessionID: job.sessionId, itemKey: it.key };
  };

  /** Records what the desktop said about a saved record ({status, docId}). */
  Job.recordSaved = function (job, index, reply) {
    const it = job.items[index];
    it.docStatus = (reply && reply.status) || 'pending';
    it.docId = (reply && reply.docId) || '';
    it.filingError = (reply && reply.filingError) || '';
    it.error = '';
    // The record was fetched: its earlier 403s are behind it.
    it.refusals = 0;
    if (it.docStatus === 'failed') {
      it.state = 'failed';
      it.error = (reply && reply.message) || 'Folio Studio could not save this record.';
      return;
    }
    if (it.docStatus === 'duplicate') {
      // Only the missing file is added: a record already in the library that has no file
      // still gets this PDF; one that has a file keeps it.
      const missingFile = reply && reply.hasFile === false;
      if (it.pdf === 'todo' && missingFile) {
        it.state = 'saved';
        return;
      }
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
      // The user checked the site: start the backoff over.
      Job.siteAnswered(job);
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
        it.pdfTries = 0;
        it.error = '';
        n += 1;
      }
    }
    if (n) {
      job.status = 'running';
      job.pauseReason = '';
      Job.siteAnswered(job);
    }
    return n;
  };

  /** Marks the job finished once nothing is left to do. */
  Job.finish = function (job, now) {
    if (job.status === 'running') {
      job.status = 'done';
      job.finishedAt = now || Date.now();
    }
  };

  /** Copies the desktop's later view of items (pending records bound, waiting PDFs attached). */
  Job.applyProgress = function (job, progress) {
    for (const p of (progress && progress.items) || []) {
      const it = job.items.find((i) => i.key === p.key);
      if (!it) continue;
      if (p.status === 'saved') it.filingError = p.filingError || '';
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
