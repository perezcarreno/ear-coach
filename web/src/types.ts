export interface Section {
  start: number;
  end: number;
  label: string;
}

/** One instrument the analysis found in the song, with a recording of its own. */
export interface Track {
  id: string; // also the kind of instrument: drums, bass, piano and so on
  name: string;
  peak: number; // how loud its loudest moments are, so a quiet instrument still lights up fully
  heard: number; // seconds of the song it sounds in
  levels: number[]; // how loud it is through the song, 0 to 99, several readings a second
}

export interface Chart {
  title: string;
  duration: number;
  tempo: number;
  beats: number[];
  sections: Section[];
  tracks: Track[];
  level_rate: number; // readings a second in each track's levels
}

export interface SongSummary {
  id: string;
  title: string;
  duration: number;
  tempo: number;
  tracks: string[]; // the names of the instruments found
  note: string; // something the analysis could not do, in words. Empty when all went well
  more: Job | null; // the second pass still at work on this song, which can be played meanwhile
}

export interface Job {
  id: string;
  title: string;
  state: 'queued' | 'working' | 'failed';
  stage: string; // what the analysis is doing now
  error: string;
  step: number; // which step that is, from 1. 0 while the song waits for its turn
  steps: number;
  progress: number; // how far along the whole analysis is, from 0 to 1
  remaining: number | null; // seconds left, once the song's length is known
  slow: boolean; // the step is running well past its usual time
  playable: boolean; // the song can already be opened while this goes on
}

export interface Library {
  ready: SongSummary[];
  working: Job[];
  speeds: number[];
}
