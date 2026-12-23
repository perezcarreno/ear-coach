import { describe, expect, it } from 'vitest';
import type { Job } from '../types';
import { moreText, percent, stepText, timeLeft } from './progress';

const job = (over: Partial<Job>): Job => ({ id: 'a', title: 'A', state: 'working', stage: 'Finding the notes', error: '', step: 2, steps: 7, progress: 0.4, remaining: 30, slow: false, playable: false, ...over });

describe('analysis progress in words', () => {
  it('names the step out of how many there are', () => {
    expect(stepText(job({}))).toBe('Step 2 of 7');
    expect(stepText(job({ step: 0, steps: 0 }))).toBe('');
  });

  it('rounds the time left to something a person would say', () => {
    expect(timeLeft(job({ remaining: 3 }))).toBe('A few seconds left');
    expect(timeLeft(job({ remaining: 32 }))).toBe('About 35 seconds left');
    expect(timeLeft(job({ remaining: 58 }))).toBe('About a minute left');
    expect(timeLeft(job({ remaining: 200 }))).toBe('About 4 minutes left');
  });

  it('says so when it cannot tell or the step is running late', () => {
    expect(timeLeft(job({ remaining: null }))).toBe('Working out how long it will take');
    expect(timeLeft(job({ slow: true }))).toBe('Taking longer than usual');
    expect(timeLeft(job({ step: 0, remaining: null }))).toBe('');
  });

  it('sums up a second pass in one line', () => {
    const second = job({ stage: 'Finding the strings, woodwinds and brass', step: 1, steps: 1, remaining: 200, playable: true });
    expect(moreText(second)).toBe('Finding the strings, woodwinds and brass · 40% · About 4 minutes left');
  });

  it('keeps the percent between 0 and 100', () => {
    expect(percent(job({ progress: 0.337 }))).toBe(34);
    expect(percent(job({ progress: 1.2 }))).toBe(100);
  });
});
