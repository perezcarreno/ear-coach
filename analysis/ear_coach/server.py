"""The local web server: the song library, uploads, analysis progress, audio and the web app itself.

Usage: uv run ear-coach
"""

import shutil
from pathlib import Path

import uvicorn
from fastapi import FastAPI, HTTPException, UploadFile
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from ear_coach import library, pipeline
from ear_coach.jobs import Analysis

SONGS = pipeline.ROOT / "songs"
WEB = pipeline.ROOT / "web" / "dist"
AUDIO_TYPES = {".mp3", ".flac", ".wav", ".m4a", ".aac", ".ogg", ".opus", ".aiff", ".aif", ".wma"}
PORT = 8772


class FreshPages(StaticFiles):
    """Serves the web app. Pages are checked for a newer build on every visit, so a rebuild shows on a plain reload."""

    def file_response(self, *args, **kwargs):
        response = super().file_response(*args, **kwargs)
        if response.media_type == "text/html":
            response.headers["Cache-Control"] = "no-cache"
        return response


def create_app(analysis: Analysis | None = None, web: Path = WEB) -> FastAPI:
    app = FastAPI(title="Ear Coach")
    analysis = analysis or Analysis(pipeline.analyze)

    @app.get("/api/songs")
    def list_songs() -> dict:
        jobs = analysis.unfinished()
        # A song on its second pass can already be played, so it is listed as ready with what is still going on.
        more = {job["id"]: job for job in jobs if job["playable"] and job["state"] == "working"}
        working = [job for job in jobs if job["id"] not in more]
        busy = {job["id"] for job in working if job["state"] != "failed"}
        ready = [library.summary(song_id) for song_id in library.song_ids() if song_id not in busy]
        ready = [{**song, "more": more.get(song["id"])} for song in ready if song]
        return {"ready": ready, "working": working, "speeds": library.SPEEDS}

    @app.post("/api/songs")
    def add_song(file: UploadFile) -> dict:
        name = Path(file.filename or "song").name
        if Path(name).suffix.lower() not in AUDIO_TYPES:
            raise HTTPException(415, f"{name} is not an audio file this app can read")
        SONGS.mkdir(parents=True, exist_ok=True)
        saved = SONGS / name
        with saved.open("wb") as target:
            shutil.copyfileobj(file.file, target)
        return analysis.add(pipeline.slugify(saved.stem), saved.stem, saved).public()

    @app.get("/api/songs/{song_id}")
    def get_song(song_id: str) -> dict:
        return _found(lambda: library.chart(song_id))

    @app.post("/api/songs/{song_id}/analysis")
    def analyze_again(song_id: str) -> dict:
        """Separates the song again from the file that was added."""
        known, original = library.summary(song_id), _original(song_id)
        if not original.exists():
            raise HTTPException(404, "The file this song was added from is no longer in the songs folder" if known else "No such song")
        return analysis.add(song_id, known["title"] if known else original.stem, original).public()

    @app.delete("/api/songs/{song_id}")
    def delete_song(song_id: str) -> dict:
        if analysis.busy_with(song_id):
            raise HTTPException(409, "This song is still being analyzed")
        was_waiting = analysis.forget(song_id)
        try:
            library.delete(song_id)
        except library.UnknownSong as problem:
            if not was_waiting:
                raise HTTPException(404, "No such song") from problem
        return {"deleted": song_id}

    @app.get("/api/songs/{song_id}/audio/{track}")
    def get_audio(song_id: str, track: str, speed: int = 100) -> FileResponse:
        try:
            return FileResponse(_found(lambda: library.audio(song_id, track, speed)), media_type="audio/flac")
        except ValueError as problem:
            raise HTTPException(422, str(problem)) from problem

    if web.is_dir():
        app.mount("/", FreshPages(directory=web, html=True), name="web")
    return app


def _found(action):
    try:
        return action()
    except (library.UnknownSong, FileNotFoundError) as problem:
        raise HTTPException(404, "No such song") from problem


def _original(song_id: str) -> Path:
    """The file a song was added from."""
    matches = [path for path in SONGS.glob("*") if pipeline.slugify(path.stem) == song_id]
    return matches[0] if matches else SONGS / f"{song_id}.wav"


def main() -> None:
    print(f"Ear Coach is running at http://127.0.0.1:{PORT}")
    uvicorn.run(create_app(), host="127.0.0.1", port=PORT, log_level="warning")


if __name__ == "__main__":
    main()
