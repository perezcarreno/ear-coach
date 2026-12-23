import type { Job } from '../types';

/** Where a song is in its analysis, such as "Step 2 of 7". Empty while it waits for its turn. */
export function stepText(job: Job): string {
  return job.step ? `Step ${job.step} of ${job.steps}` : '';
}

/** How far along the whole analysis is, as a whole percent. */
export function percent(job: Job): number {
  return Math.round(Math.min(Math.max(job.progress, 0), 1) * 100);
}

/** What a second pass is doing to a song that can already be played, in one line. */
export function moreText(job: Job): string {
  return [job.stage, `${percent(job)}%`, timeLeft(job)].filter(Boolean).join(' · ');
}

/** How long the analysis still needs, in words. Empty while the song waits for its turn. */
export function timeLeft(job: Job): string {
  if (!job.step) return '';
  if (job.slow) return 'Taking longer than usual';
  if (job.remaining === null) return 'Working out how long it will take';
  if (job.remaining < 8) return 'A few seconds left';
  if (job.remaining < 55) return `About ${Math.ceil(job.remaining / 5) * 5} seconds left`;
  const minutes = Math.ceil(job.remaining / 60);
  return minutes === 1 ? 'About a minute left' : `About ${minutes} minutes left`;
}
