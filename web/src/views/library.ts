import { api } from '../api';
import { clock } from '../theme';
import type { Job, Library, SongSummary } from '../types';
import { carefulButton, el } from '../ui/dom';
import { moreText, percent, stepText, timeLeft } from '../ui/progress';

const POLL_MS = 1000;

/** The row of a song being analyzed. It is kept and updated in place, so its bar glides from one reading to the next. */
interface Working {
  row: HTMLElement;
  show(job: Job): void;
}

/** The first screen: the songs you have added, and the place to add more. */
export function mountLibrary(root: HTMLElement): () => void {
  const list = el('div', { class: 'songs' });
  const notice = el('p', { class: 'notice', hidden: true });
  const picker = el('input', { type: 'file', accept: 'audio/*', multiple: true, hidden: true });
  const addButton = el('button', { class: 'primary', type: 'button', onclick: () => picker.click() }, 'Add songs');
  const dropping = el('div', { class: 'dropping', hidden: true }, 'Drop the files to add them');
  const working = new Map<string, Working>();
  let listed = '';
  let timer = 0;
  let closed = false;

  const say = (message: string) => {
    notice.textContent = message;
    notice.hidden = !message;
  };

  const refresh = async () => {
    window.clearTimeout(timer);
    try {
      const library = await api.library();
      if (closed) return;
      // The second pass reports new numbers every time, and they must not redraw the whole list.
      const steady = library.ready.map((song) => ({ ...song, more: Boolean(song.more) }));
      const lineup = JSON.stringify([steady, library.working.map((job) => [job.id, job.state, job.error])]);
      if (lineup !== listed) list.replaceChildren(...rows(library, working, refresh, say));
      listed = lineup;
      for (const job of library.working) if (job.state !== 'failed') working.get(job.id)?.show(job);
      for (const song of library.ready) {
        const line = song.more && list.querySelector(`[data-more="${song.id}"]`);
        if (line) line.textContent = moreText(song.more!);
      }
      const unfinished = library.working.some((job) => job.state !== 'failed') || library.ready.some((song) => song.more);
      if (unfinished) timer = window.setTimeout(refresh, POLL_MS);
    } catch (problem) {
      say(`The library could not be loaded. ${(problem as Error).message}`);
    }
  };

  const add = async (files: Iterable<File>) => {
    say('');
    for (const file of files) {
      try {
        await api.addSong(file);
      } catch (problem) {
        say((problem as Error).message);
      }
    }
    await refresh();
  };

  picker.addEventListener('change', () => {
    void add(picker.files ?? []);
    picker.value = '';
  });
  const over = (event: DragEvent) => {
    event.preventDefault();
    dropping.hidden = event.type !== 'dragover';
  };
  const dropped = (event: DragEvent) => {
    over(event);
    void add(event.dataTransfer?.files ?? []);
  };
  window.addEventListener('dragover', over);
  window.addEventListener('dragleave', over);
  window.addEventListener('drop', dropped);

  root.replaceChildren(
    el(
      'div',
      { class: 'library' },
      el('header', { class: 'masthead' }, el('div', {}, el('h1', {}, 'Ear Coach'), el('p', {}, 'Hear every instrument inside your own songs.')), addButton),
      picker,
      notice,
      list,
      el('p', { class: 'hint' }, 'You can also drop audio files anywhere on this page. A four-minute song takes less than a minute to analyze. A song with an orchestra then gets a slower second pass that finds its strings, woodwinds and brass. You can open the song while that runs.'),
      dropping,
    ),
  );
  void refresh();

  return () => {
    closed = true;
    window.clearTimeout(timer);
    window.removeEventListener('dragover', over);
    window.removeEventListener('dragleave', over);
    window.removeEventListener('drop', dropped);
  };
}

function rows(library: Library, working: Map<string, Working>, refresh: () => void, say: (message: string) => void): HTMLElement[] {
  if (!library.ready.length && !library.working.length) {
    return [el('div', { class: 'empty' }, el('h2', {}, 'No songs yet'), el('p', {}, 'Add a song and Ear Coach will separate its instruments, so you can listen to each one alone and watch what it does on stage.'))];
  }
  const act = (action: () => Promise<unknown>) => async () => {
    try {
      await action();
    } catch (problem) {
      say((problem as Error).message);
    }
    refresh();
  };
  const busy = new Set(library.working.filter((job) => job.state !== 'failed').map((job) => job.id));
  for (const id of working.keys()) if (!busy.has(id)) working.delete(id);
  const rowFor = (job: Job) => {
    if (job.state === 'failed') return failedRow(job, act);
    if (!working.has(job.id)) working.set(job.id, workingRow(job));
    return working.get(job.id)!.row;
  };
  return [...library.working.map(rowFor), ...library.ready.map((song) => songRow(song, act))];
}

type Act = (action: () => Promise<unknown>) => () => Promise<void>;

function failedRow(job: Job, act: Act): HTMLElement {
  return el(
    'article',
    { class: 'song failed' },
    el('div', { class: 'song-main' }, el('h2', {}, job.title), el('p', { class: 'meta' }, `Analysis failed: ${job.error}`)),
    el(
      'div',
      { class: 'song-actions' },
      el('button', { class: 'quiet', onclick: act(() => api.analyzeAgain(job.id)) }, 'Try again'),
      el('button', { class: 'quiet', onclick: act(() => api.deleteSong(job.id)) }, 'Remove'),
    ),
  );
}

/** Shows which step the analysis is on, how far along it is and how long is left. */
function workingRow(job: Job): Working {
  const step = el('span', { class: 'step' });
  const stage = el('span', { class: 'stage-name' });
  const share = el('span', { class: 'share' });
  const left = el('span', { class: 'left' });
  const fill = el('div', { class: 'fill' });
  const bar = el('div', { class: 'progress', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100' }, fill);
  const row = el('article', { class: 'song working' }, el('div', { class: 'song-main' }, el('h2', {}, job.title), el('p', { class: 'meta doing' }, step, stage, share, left), bar));
  const show = (now: Job) => {
    const done = percent(now);
    step.textContent = stepText(now);
    step.hidden = !now.step;
    stage.textContent = now.stage;
    share.textContent = `${done}%`;
    share.hidden = !now.step;
    left.textContent = timeLeft(now);
    fill.style.width = `${done}%`;
    bar.setAttribute('aria-valuenow', String(done));
    bar.setAttribute('aria-valuetext', [stepText(now), now.stage, timeLeft(now)].filter(Boolean).join(', '));
    row.classList.toggle('waiting', !now.step);
  };
  show(job);
  return { row, show };
}

function songRow(song: SongSummary, act: Act): HTMLElement {
  const facts = [clock(song.duration), `${Math.round(song.tempo)} BPM`, song.tracks.join(', ')];
  const remove = carefulButton('Delete', 'Click again to delete', () => void act(() => api.deleteSong(song.id))());
  remove.title = 'Removes the separated recordings. The original file stays in the songs folder.';
  return el(
    'article',
    { class: 'song' },
    el(
      'a',
      { class: 'song-main', href: `#/song/${song.id}` },
      el('h2', {}, song.title),
      el('p', { class: 'meta' }, ...facts.map((fact) => el('span', {}, fact))),
      song.more ? el('p', { class: 'meta more', 'data-more': song.id }, moreText(song.more)) : null,
      song.note ? el('p', { class: 'meta note' }, song.note) : null,
    ),
    el(
      'div',
      { class: 'song-actions' },
      el('a', { class: 'button', href: `#/song/${song.id}` }, 'Open'),
      // the second pass is still writing this song's recordings, so they cannot be redone or removed yet
      ...(song.more ? [] : [el('button', { class: 'quiet', title: 'Separate the instruments again from the original file', onclick: act(() => api.analyzeAgain(song.id)) }, 'Analyze again'), remove]),
    ),
  );
}
