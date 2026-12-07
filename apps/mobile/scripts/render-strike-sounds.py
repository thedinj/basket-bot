"""
Renders public/sounds/<css-class>.mp3 - one score per munition - from the raw clips in scripts/strike-sounds/.

Every score shares its clock with the animation: 0s in the file is the first frame of the overlay,
so the `at` times below are read straight off the keyframes in src/components/shared/overlay/.
Retime an animation and its recipe here has to follow.

    uv run --with numpy --with imageio-ffmpeg scripts/render-strike-sounds.py scripts/strike-sounds public/sounds
"""

import subprocess
import sys
from pathlib import Path

import imageio_ffmpeg
import numpy as np

FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()
RATE = 44100
# Loudest 200ms of every score, measured above 120Hz because phone speakers drop the rest.
TARGET_DB = -14.0
CEILING = 0.89


def clip(src, start, end, at, gain=0.0, tempo=1.0, speed=1.0, pan=0.0, fade_in=0.004, fade_out=0.05):
    """`tempo` stretches without changing pitch, `speed` is tape-style. `pan` is -1..1."""
    return dict(locals())


# MIRV impact points, as (delay, left%) from mirvSalvo.css.
WARHEADS = [(0.12, 22), (0.28, 71), (0.40, 33), (0.56, 63), (0.72, 12), (0.88, 87)]

RECIPES = {
    # Beam held for the 1s downward sweep, then a thinner, higher echo for the return scan.
    "orbital-lance": [
        clip("orbital-lance_2_short-energy-beam-shot", 0.03, 1.8, 0.0, tempo=0.7, fade_out=0.8),
        clip("orbital-lance_2_short-energy-beam-shot", 0.03, 0.75, 0.9, gain=-9, tempo=0.65, speed=1.5, fade_out=0.25),
    ],
    # Detonation on the shockwave's first frame.
    "tactical-airburst": [
        clip("tactical-airburst_2_nuclear-explosion", 0.035, 3.0, 0.11, fade_out=1.2),
    ],
    # Whoosh stretched over the fall, hit as the rod meets the bottom edge at 0.62s.
    "kinetic-rod": [
        clip("kinetic-rod_3_cinematic-swoosh-impact", 0.14, 0.385, 0.18, gain=-1, tempo=0.55, fade_in=0.1, fade_out=0.03),
        clip("kinetic-rod_3_cinematic-swoosh-impact", 0.38, 1.9, 0.6, fade_out=0.5),
    ],
    # Charge while the brackets converge; the source's own dead beat, then the slug at 0.85s.
    "railgun": [
        clip("railgun_1_charging-and-firing", 0.47, 1.73, 0.0, gain=-5, tempo=1.52, fade_in=0.25, fade_out=0.02),
        clip("railgun_1_charging-and-firing", 1.76, 2.55, 0.85, fade_out=0.2),
    ],
    # One boom per warhead, panned to where it lands, then the missile closing on the combined flash.
    "mirv-salvo": [
        clip("mirv-salvo_1_impact-boom-repeat", 0.075, 0.6, delay + 0.03, gain=-5, speed=1.6 - 0.08 * i,
             pan=(left - 50) / 50 * 0.7, fade_out=0.25)
        for i, (delay, left) in enumerate(WARHEADS)
    ] + [clip("mirv-salvo_1_missile-boom-final", 0.34, 3.3, 0.0, gain=3, fade_in=0.8, fade_out=1.0)],
    # 27-97Hz at source, which a phone cannot reproduce; tape speed lifts it into range.
    "null-pulse": [
        clip("null-pulse_2_emp-blast2", 0.05, 3.03, 0.09, speed=3.6, fade_out=0.15),
    ],
    # Charge tone compressed into the convergence, boom at ignition, falling chirp as afterimage.
    "solar-lens": [
        clip("solar-lens_3_laser-charge-up", 0.1, 1.84, 0.05, gain=-8, tempo=1.5, fade_in=0.05),
        clip("kinetic-rod_1_boom-swoosh-impact", 0.375, 1.7, 1.2, fade_out=0.6),
        clip("solar-lens_3_laser-charge-up", 2.1, 2.45, 1.4, gain=-14),
    ],
    # Riser and indrawn air both resolve at 1.17s, when the horizon collapses to a point.
    "event-horizon": [
        clip("event-horizon_3_riser-hit", 0.53, 3.4, 0.0, gain=-1, fade_in=0.1, fade_out=1.0),
        clip("event-horizon_2_reverse-air-suction", 0.5, 1.8, 0.0, gain=2),
    ],
    # Snap on the blade, silence on the hold, second draw as the gap opens at 0.38s.
    "equatorial-guillotine": [
        clip("equatorial-guillotine_2_sword-slash", 0.155, 0.5, 0.0, tempo=1.6, fade_out=0.06),
        clip("equatorial-guillotine_2_sword-slash", 1.28, 2.1, 0.38, fade_out=0.2),
    ],
    # Scan hum swells as the mesh advances; the cutting volley lands with the seams at 1.08s.
    "laser-lattice": [
        clip("laser-lattice_1_weapons-scan", 0.05, 1.2, 0.0, gain=-6, fade_in=0.2, fade_out=0.12),
        clip("laser-lattice_2_attack-laser", 0.015, 0.8, 1.08, fade_out=0.3),
    ],
}


def decode(path, c):
    filters = f"aresample={RATE},atrim={c['start']}:{c['end']},asetpts=PTS-STARTPTS"
    if c["speed"] != 1:
        filters += f",asetrate={int(RATE * c['speed'])},aresample={RATE}"
    if c["tempo"] != 1:
        filters += f",atempo={c['tempo']}"
    raw = subprocess.run(
        [FFMPEG, "-v", "error", "-i", str(path), "-af", filters, "-ac", "1", "-ar", str(RATE), "-f", "f32le", "-"],
        capture_output=True, check=True,
    ).stdout
    audio = np.frombuffer(raw, np.float32).astype(np.float64)
    return audio / np.abs(audio).max()


def mix(clips_dir, recipe):
    layers = []
    for c in recipe:
        audio = decode(clips_dir / f"{c['src']}.mp3", c) * 10 ** (c["gain"] / 20)
        n_in, n_out = int(c["fade_in"] * RATE), int(c["fade_out"] * RATE)
        audio[:n_in] *= np.linspace(0, 1, n_in)
        audio[-n_out:] *= np.linspace(1, 0, n_out) ** 2
        layers.append((int(c["at"] * RATE), audio, c["pan"]))

    out = np.zeros((max(at + len(a) for at, a, _ in layers), 2))
    for at, audio, pan in layers:
        angle = (pan + 1) * np.pi / 4
        out[at : at + len(audio)] += audio[:, None] * np.array([np.cos(angle), np.sin(angle)]) * np.sqrt(2)
    return out


def audible_db(audio):
    spectrum = np.fft.rfft(audio.mean(axis=1))
    spectrum[np.fft.rfftfreq(len(audio), 1 / RATE) < 120] = 0
    power = np.fft.irfft(spectrum, len(audio)) ** 2
    window = RATE // 5
    return 10 * np.log10(np.convolve(power, np.ones(window) / window, "valid").max() + 1e-12)


def master(audio):
    # Sub-bass is silent on a phone but would still drive the limiter, flattening everything else.
    spectrum = np.fft.rfft(audio, axis=0)
    freqs = np.fft.rfftfreq(len(audio), 1 / RATE)
    audio = np.fft.irfft(spectrum * (freqs**2 / (freqs**2 + 70**2))[:, None], len(audio), axis=0)

    low, high = 0.01, 50.0
    for _ in range(30):
        gain = np.sqrt(low * high)
        limited = np.tanh(audio * gain / CEILING) * CEILING
        low, high = (gain, high) if audible_db(limited) < TARGET_DB else (low, gain)
    return limited


def main():
    clips_dir, out_dir = Path(sys.argv[1]), Path(sys.argv[2])
    for name, recipe in RECIPES.items():
        audio = master(mix(clips_dir, recipe))
        target = out_dir / f"{name}.mp3"
        subprocess.run(
            [FFMPEG, "-v", "error", "-y", "-f", "f32le", "-ar", str(RATE), "-ac", "2", "-i", "-",
             "-map_metadata", "-1", "-b:a", "128k", str(target)],
            input=audio.astype(np.float32).tobytes(), check=True,
        )
        print(f"{name:24} {len(audio) / RATE:.2f}s {audible_db(audio):6.1f}dB {target.stat().st_size // 1024}KB")


main()
