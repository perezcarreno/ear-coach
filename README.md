# Ear Coach

Train your ear by taking songs apart. Add an audio file and Ear Coach separates it into one track
per instrument, then puts you at the mixing console of an empty theater. Every instrument has a
place on stage that lights up while it plays, and a channel strip with a fader, mute and solo, so
you can see and hear what each one is doing.

![The console in front of the stage, with every instrument lit](docs/mixer.jpg)

Ear Coach runs on your own computer. Your songs stay there and nothing is uploaded.

It is a sibling of [Bass Coach](https://github.com/perezcarreno/bass-coach) and
[Piano Coach](https://github.com/perezcarreno/piano-coach) and works the same way.

## What you get

- **A track per instrument.** Vocals, drums, bass, guitar and piano each get their own track, and
  everything else in the song goes to a track called Other. Only instruments that are really in
  the song get a strip.
- **Strings, woodwinds and brass for songs with an orchestra.** When Other is a real part of the
  song, a slower second pass splits it into those three families. You can open and play the song
  while that runs, and the new strips appear when it is done.
- **A stage that shows who is playing.** Each instrument stands in its own place in a 3D theater,
  with a lamp over it. The beam, the pool of light on the floor and the instrument itself get
  brighter as it plays louder, measured against that instrument's own loudest moments, so a quiet
  part still shows.
- **A console built like a studio desk.** The mixer is a 3D console in the style of a large
  recording desk, as wide as the song needs. You drag ridged metal fader caps, press the red MUTE
  and the SOLO button beside each fader, and watch a VU meter with a name display over every
  strip and two bigger ones for the output. Solo one or more strips and
  everything else goes silent. A silenced instrument turns grey on stage and keeps a faint trace
  of what it plays, so you can see what you are missing.
- **Transport on the desk.** The center section has the time counter, the speed buttons, CLEAR,
  and a tape-machine transport: back to the start, back and forward five seconds, stop, play and
  cycle, which repeats the section the song is in. The master fader sits beside them.
- **A map of the song.** A strip across the top shows the sections (A, B, C) and one lane per
  instrument that is bright wherever that instrument plays. Click it to jump there.
- **Practice tools.** Loop a section or any range you drag, and slow the song down to as little as
  50% without changing its pitch.

![One instrument soloed: the piano is lit and ringed, and its SOLO button glows on the console](docs/solo.jpg)

## What you need

- **A Mac with Apple Silicon** is what this was built and tested on. The analysis runs on the
  Apple GPU and falls back to the CPU elsewhere, so Linux and Windows may work but are untested
  and will be slower.
- **[uv](https://docs.astral.sh/uv/)**, which installs Python 3.11 and the Python packages for you.
- **Node.js** 22.12 or newer.
- **ffmpeg** with the rubberband filter. The Homebrew build has it: `brew install ffmpeg`.

## Set it up

```bash
git clone https://github.com/perezcarreno/ear-coach.git
cd ear-coach/web
npm install
npm run build
cd ../analysis
uv run ear-coach
```

Then open http://127.0.0.1:8772.

The first start is slow: uv installs PyTorch and the other packages, and the page can take a
couple of minutes to answer. Later starts take a few seconds. The first song you add also
downloads the separation model, which is about 700 MB, into the `models` folder. After that, a
four-minute song takes about two minutes to analyze on an M1 Max.

The first song that needs the second pass downloads a second model, which is 1.4 GB, into the
same folder. The second pass takes a little over half a minute for each minute of music.

## Use it

1. Click **Add songs**, or drop audio files anywhere on the page. MP3, FLAC, WAV, M4A, AAC, OGG,
   Opus, AIFF and WMA files work. While a song is analyzed, the page shows the step it is on and
   about how long is left.
2. When the analysis finishes, click **Open** on the song.
3. Press **PLAY** on the console and watch the stage. Then press **SOLO** on a strip, or click
   an instrument on stage, to hear it alone. Add a second solo to hear how two parts fit together.
4. Bring the other instruments back one at a time and listen for each one inside the full mix.

| Key | What it does |
| --- | --- |
| Space | Play or pause |
| ← → | Jump back or ahead 5 seconds |
| Home | Go to the start |
| 1 to 9 | Solo that strip, counting from the left |
| Shift 1 to 9 | Mute that strip |
| 0 | Clear every solo and mute |
| L | Loop the section you're in |
| Esc | Stop the loop |

To loop part of a song, click **Loop section** for the part that's playing, or click
**Loop a range** and drag across the map. Drag a fader cap to move it, or click anywhere along
its slot to bring it there. Double-click a fader to put it back at 0 dB. **CLEAR** lifts every
solo and mute. Stop holds the song where it is, and a second press goes back to the start.

## Good to know

- **Families, not single instruments.** The second pass tells strings, woodwinds and brass apart.
  It does not split violins from violas or a flute from a clarinet. The notes under "Make it your
  own" say what was tried. Synths and anything else without a track of its own stay in **Other**.
- The second pass only runs when Other is audible for at least a fifth of the song. A pop song
  with a few horn stabs keeps its Other strip and is ready as fast as before.
- The second pass works best on classical recordings. In a busy band mix it finds less, and a
  saxophone section can land under Woodwinds or Brass. Plucked strings are sometimes left in
  Other.
- Analysis shares the graphics chip with the stage and the console. It takes longer while a song
  is open and playing, and while other heavy work runs on the computer.
- If the second pass fails, for example without a network connection for the download, the song
  keeps its first set of strips and the library shows a note.
- Separation is good and it's still a guess. You will sometimes hear a little of one instrument
  in another's track, most often between piano, guitar and Other.
- An instrument needs to play for a few seconds, and for at least 3% of the song, to get a strip.
  The sound of anything below that is kept in Other, so the strips together are always the whole
  recording.
- A faint strip can show up for an instrument that is not there, when the model hears part of one
  instrument as another. A recording of a single instrument gets a single strip.
- Soloing a strip that is also muted plays it. Solo wins, so one click always lets you hear an
  instrument.
- Every control on the console works except the jog wheel, which only turns with the song. The
  two monitor speakers beside a small console are for show, and their woofers move with the sound.
- The same controls also exist as plain page controls under the 3D console, out of sight, so the
  Tab key and a screen reader can reach them.
- Each song keeps one recording per instrument on disk, about 50 to 100 MB for a four-minute song,
  and a little more than that again for each slower speed you use.
- The server only answers on your own computer (127.0.0.1) and has no login.
- The repo ships no music. Add only audio you have the right to use.

## How it works

1. ffmpeg decodes the song, and the BS-Roformer SW model splits it into vocals, drums, bass,
   guitar, piano and everything else. If that model cannot be downloaded or cannot run on the
   computer, [Demucs](https://github.com/adefossez/demucs) (`htdemucs_6s`) does this step. It is
   faster and less exact, and the library says so on the song.
2. Each track is measured against the whole song. A track that is barely there is folded into
   Other, and the rest are saved as one FLAC file each. The song can be played from here on.
3. If Other is a real part of the song, a second model listens to that track alone: the 53-stem
   "MVSep Mega" BS-Roformer from
   [Music-Source-Separation-Training](https://github.com/ZFTurbo/Music-Source-Separation-Training).
   Its strings, woodwind and brass estimates are used to share the Other track out, band by band,
   so the new strips and what is left of Other still add up to the recording.
4. The loudness of every track through the song is stored for the map, along with the level of
   its loudest moments.
5. Beats come from the drum track and the sections from the full mix.
6. The browser plays every track at once with WebAudio. Each one runs through a meter and its own
   fader into the master fader. The meters drive the stage and the console, which are both drawn
   with [Three.js](https://threejs.org).
7. Slowed-down versions are made by ffmpeg the first time you ask for a speed. All tracks are
   stretched in one pass so they stay lined up.

## Work on it

The server serves the built app from `web/dist`. After editing anything in `web/src`:

```bash
cd web && npm run build
```

For live reload, keep the server running and start `npm run dev` in `web/`.

Run the tests with:

```bash
cd analysis && uv run pytest
```

```bash
cd web && npm test
```

Where things live:

- `analysis/ear_coach/` is the Python side: separation, level measurement, section detection and
  the local server.
- `web/src/` is the app: the library, the mixer, the audio engine, the stage and the console.
- `web/src/stage/` holds the theater. `layout.ts` says where each kind of instrument stands,
  `props.ts` builds their shapes, `set.ts` the stage itself and `house.ts` the seats and walls.
- `web/src/console/` holds the 3D console. `geometry.ts` has its sizes and `desk.ts` builds it
  and handles the mouse.
- `songs/` holds the files you add, `library/` holds one folder per analyzed song, and `models/`
  holds the downloaded second-pass model. All three are ignored by git.

## Make it your own

Fork it and change whatever you like. The colors live in `web/src/theme.ts` and at the top of
`web/src/styles.css`, which makes a new look a quick first change.

The most wanted next step is single instruments. The second pass was scored on a test mix made
from recordings of each orchestra part played alone, where 0 dB means as much error as signal and
10 dB is clean. Families came out well: strings 8 to 11 dB, woodwinds 8 dB, horns 6 dB. Inside
the strings, violins as a group reached 7 to 8 dB, but viola and cello stayed near 1 dB, with half
of the viola landing in the cello track. Flute, clarinet and bassoon reached 3 to 6 dB. That is
why the app stops at families.

Other models that were tried: a strings-only BS-Roformer
([gilliaan](https://huggingface.co/gilliaan/Stem-Separation-Models)) scored about 2 dB higher on
string sections and would be a good optional extra. Meta's DeFormer needed far more memory than a
64 GB Mac has to spare, and SAM Audio's small model could not tell the instruments apart.

The second pass lives in `analysis/ear_coach/orchestra.py`. `FAMILIES` lists which of the model's
53 instruments make up each strip, so trying violins or a flute as strips of their own is a small
change there and in `INSTRUMENTS` in `pipeline.py`. The stage gives a spare place and color to
any kind of track it does not know.

If you build something, open an issue or a pull request and share it. Bug reports are welcome
too, and the name of the instrument that went missing or showed up by mistake helps a lot.

## Credits

Ear Coach stands on the BS-Roformer SW six-stem model, [Demucs](https://github.com/adefossez/demucs),
the MVSep Mega model and BS-Roformer code from
[Music-Source-Separation-Training](https://github.com/ZFTurbo/Music-Source-Separation-Training)
by Roman Solovyev, which builds on [BS-RoFormer](https://github.com/lucidrains/BS-RoFormer) by
Phil Wang, [librosa](https://librosa.org),
[PyTorch](https://pytorch.org), [FastAPI](https://fastapi.tiangolo.com),
[Three.js](https://threejs.org) and [Vite](https://vite.dev). The typefaces are Instrument Sans and
DM Mono.

## License

[MIT](LICENSE)

The two files in `analysis/ear_coach/roformer/` come from Music-Source-Separation-Training and keep
its MIT license. The models are downloaded when first needed and are not part of this repo. The
BS-Roformer SW weights come from a
[community copy](https://huggingface.co/enerjazzer/BS-ROFO-SW-Fixed) that states no license. The
MVSep Mega weights have no license file of their own; their author has said they are MIT. Check
both yourself before any commercial use.
