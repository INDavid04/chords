import json
import os
import librosa
import sys
import tempfile
import uuid
import subprocess
import numpy as np
from pathlib import Path
from collections import Counter

# Profilele Krumhansl-Kessler, liniile 38-39: https://github.com/jackmcarthur/musical-key-finder/blob/master/keyfinder.py
MAJOR_PROFILE = np.array([6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88])
MINOR_PROFILE = np.array([6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17])

NOTES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]

SEMITONES_TO_DEGREE = {
    0: "1", 2: "2", 4: "3", 5: "4", 7: "5", 9: "6", 11: "7"
}

KNOWN_PROGRESSIONS = {
    "Bright Rock": ["1", "2", "4", "1"],
    "Classic Resolution": ["1", "2m", "5", "1"],
    "Folk": ["1", "3m", "4", "5"],
    "Sentimental": ["1", "3m", "6m", "4"],
    "Blues": ["1", "4", "1", "5"],
    "Vintage Pop": ["1", "4", "2m", "5"],
    "Minor Plagal": ["1", "4", "4m", "1"],
    "Hymn": ["1", "4", "5", "1"],
    "Country": ["1", "4", "5", "4"],
    "Rock": ["1", "4", "6m", "5"],
    "Indie Pop": ["1", "5", "2m", "4"],
    "Emotional Pop": ["1", "5", "2m", "6m"],
    "Pop Rock": ["1", "5", "4", "5"],
    "Pachelbel": ["1", "5", "6m", "3m"],
    "Pop": ["1", "5", "6m", "4"],
    "Jazz": ["1", "6m", "2m", "5"],
    "Anime": ["1", "6m", "3m", "7m"],
    "Canon Half-Time": ["1", "6m", "4", "2m"],
    "Classic": ["1", "6m", "4", "5"],
    "Descending Bassline": ["1", "7m", "6m", "4"],

    "Gospel Jazz": ["2", "5", "1", "6m"],
    "Daft Punk": ["2m", "4", "6m", "5"],
    "Smooth Jazz": ["2m", "5", "1", "1"],

    "Jazz Turnaround": ["3m", "6m", "2m", "5"],

    "Subdominant": ["4", "1", "5", "6m"],
    "Stadium Pop": ["4", "1", "6m", "5"],
    "Royal Road": ["4", "5", "3m", "6m"],
    "Hopscotch": ["4", "5", "6m", "1"],
    "Uplifting Pop": ["4", "6m", "5", "1"],

    "Southern Rock": ["5", "4", "1", "1"],

    "Dorian Rock": ["6m", "1", "5", "2"],
    "Jumbled Pop": ["6m", "1", "5", "4"],
    "Minor Cadence": ["6m", "2m", "5", "1"],
    "Minor Climb": ["6m", "3m", "4", "5"],
    "Epic Minor": ["6m", "4", "1", "3"],
    "Minor Start": ["6m", "4", "1", "5"],
    "Dark Anthem": ["6m", "4", "5", "6m"],
    "Cinematic Minor": ["6m", "5", "3m", "4"],
    "Andalusian Cadence": ["6m", "5", "4", "3"],
    "Ballad": ["6m", "5", "4", "5"],
}


MAX_DURATION_SECONDS = int(os.environ.get("MIR_MAX_DURATION_SECONDS", "120"))


# Descarca primele max_duration secunde audio cu yt-dlp (nativ) prin pipe in ffmpeg -> wav mono 22050Hz
def download_wav(url: str, wav_path: Path, max_duration: int = MAX_DURATION_SECONDS) -> None:
    yt_cmd = [
        "yt-dlp", "--no-playlist", "--js-runtimes", "node", "--remote-components", "ejs:github", "--no-warnings", "-q",
        "-f", "bestaudio[abr<=128]/bestaudio/best",
    ]
    cookies_env = os.environ.get("YT_DLP_COOKIES", "").strip()
    default_cookies = Path(__file__).resolve().parent.parent / "cookies.txt"
    cookies_path = Path(cookies_env) if cookies_env else default_cookies
    if cookies_path.is_file():
        yt_cmd.extend(["--cookies", str(cookies_path)])
    yt_cmd.extend(["-o", "-", url])
    ff_cmd = [
        "ffmpeg", "-nostdin", "-y", "-loglevel", "error",
        "-t", str(max_duration), "-i", "pipe:0",
        "-ac", "1", "-ar", "22050", str(wav_path),
    ]
    yt_proc = subprocess.Popen(yt_cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    ff_proc = subprocess.Popen(ff_cmd, stdin=yt_proc.stdout, stderr=subprocess.PIPE)
    yt_proc.stdout.close()

    _, ff_err = ff_proc.communicate()
    if yt_proc.poll() is None:
        yt_proc.terminate()
    _, yt_err = yt_proc.communicate()

    if ff_proc.returncode != 0 or not wav_path.exists() or wav_path.stat().st_size == 0:
        raise RuntimeError(
            f"Audio download failed (ffmpeg={ff_proc.returncode}): "
            f"{ff_err.decode(errors='replace')} {yt_err.decode(errors='replace')}".strip()
        )


def estimate_key(chroma: np.ndarray) -> str:
    mean_c = np.mean(chroma, axis=1)
    best_score, best_key = -999.0, "C"
    for shift in range(12):
        maj_s = float(np.dot(mean_c, np.roll(MAJOR_PROFILE, shift)))
        min_s = float(np.dot(mean_c, np.roll(MINOR_PROFILE, shift)))
        if maj_s > best_score:
            best_score, best_key = maj_s, NOTES[shift]
        if min_s > best_score:
            best_score, best_key = min_s, NOTES[(shift + 3) % 12]
    return best_key


def beat_chords(chroma: np.ndarray, beat_frames: np.ndarray) -> list[str]:
    templates = {}
    for i, n in enumerate(NOTES):
        maj = np.zeros(12)
        maj[[i, (i + 4) % 12, (i + 7) % 12]] = 1.0
        min_v = np.zeros(12)
        min_v[[i, (i + 3) % 12, (i + 7) % 12]] = 1.0
        templates[n] = maj
        templates[f"{n}m"] = min_v

    synced = librosa.util.sync(chroma, beat_frames, aggregate=np.median)
    return [
        max(templates, key=lambda c: float(np.dot(synced[:, i], templates[c])))
        for i in range(synced.shape[1])
    ]


def to_degree(chord: str, key: str) -> str:
    minor = chord.endswith("m") and not chord.endswith("dim")
    root = chord[:-1] if minor else chord
    if root not in NOTES or key not in NOTES:
        return chord
    interval = (NOTES.index(root) - NOTES.index(key)) % 12
    deg = SEMITONES_TO_DEGREE.get(interval)
    if deg is None:
        deg = SEMITONES_TO_DEGREE[min(SEMITONES_TO_DEGREE, key=lambda s: min(abs(s - interval), 12 - abs(s - interval)))]
    return f"{deg}m" if minor else deg


def closest_progression(degrees: list[str]) -> tuple[str, list[str]] | None:
    if len(degrees) < 4:
        return None
    best = None
    for i in range(len(degrees) - 3):
        win = degrees[i:i + 4]
        if len(set(win)) <= 1:
            continue
        for name, target in KNOWN_PROGRESSIONS.items():
            diffs = sum(1 for a, b in zip(win, target) if a != b)
            if best is None or diffs < best[0]:
                best = (diffs, name, target)
    return (best[1], best[2]) if best else None


def main() -> None:
    if len(sys.argv) < 2:
        print("Folosire: python test.py <link_youtube> [gama] [--json]")
        return

    url = sys.argv[1]
    extra_args = sys.argv[2:]
    json_mode = "--json" in extra_args
    positional = [a for a in extra_args if not a.startswith("--")]
    key_arg = positional[0] if positional and positional[0] in NOTES else None

    temp_wav = Path(tempfile.gettempdir()) / f"tmp_{uuid.uuid4().hex}.wav"

    try:
        download_wav(url, temp_wav)
        y, sr = librosa.load(str(temp_wav), sr=22050, mono=True, duration=float(MAX_DURATION_SECONDS))
        y_harm, _ = librosa.effects.hpss(y)
        chroma = librosa.feature.chroma_cqt(y=y_harm, sr=sr)
        _, beats = librosa.beat.beat_track(y=y_harm, sr=sr)

        key = key_arg or estimate_key(chroma)
        chords = beat_chords(chroma, beats)

        bar_chords = []
        for i in range(0, len(chords), 4):
            grp = chords[i:i + 4]
            counts = Counter(grp)
            dom = max(grp, key=lambda c: counts[c])
            bar_chords.append(dom)

        degrees = [to_degree(c, key) for c in bar_chords]
        match = closest_progression(degrees)

        if json_mode:
            payload = {
                "key": key,
                "progressionName": match[0] if match else None,
                "progressionDegrees": match[1] if match else (degrees[:4] if degrees else [])
            }
            print(json.dumps(payload))
    finally:
        temp_wav.unlink(missing_ok=True)


if __name__ == "__main__":
    main()
    