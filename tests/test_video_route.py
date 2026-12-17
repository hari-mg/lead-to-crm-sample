"""The no-install video route: video/mkvideo.m (Objective-C on macOS's own frameworks) joins stills and narration audio into an mp4 and writes captions.
Skipped when this is not a Mac with clang and an SDK the linker can read. Sample project, made-up data."""
import struct
import subprocess
import tempfile
import unittest
import wave
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def png(path, w=640, h=400):
    rows = b"".join(b"\x00" + b"".join(bytes([(x * 255) // w, (y * 255) // h, 120]) for x in range(w)) for y in range(h))
    def chunk(t, d): return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)
    path.write_bytes(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b""))


def tone(path, seconds):
    with wave.open(str(path), "wb") as f:
        f.setnchannels(1); f.setsampwidth(2); f.setframerate(24000)
        f.writeframes(b"".join(struct.pack("<h", int(8000 * ((i // 40) % 2 * 2 - 1))) for i in range(int(24000 * seconds))))


class VideoRoute(unittest.TestCase):
    def test_builds_a_playable_mp4_with_audio_and_captions(self):
        try:
            b = subprocess.run(["sh", str(ROOT / "video" / "build.sh")], capture_output=True, text=True, timeout=120)
        except FileNotFoundError:
            self.skipTest("no sh")
        if b.returncode != 0:
            self.skipTest("not buildable here: " + b.stderr[-200:])
        with tempfile.TemporaryDirectory() as d:
            d = Path(d)
            png(d / "a.png"); png(d / "b.png", 800, 450); tone(d / "a.wav", 1.5); tone(d / "b.wav", 1.0)
            (d / "plan.json").write_text('{"width":640,"height":360,"pad":0.5,"shots":[{"image":"%s","audio":"%s","caption":"First caption."},{"image":"%s","audio":"%s","caption":"Second caption."}]}'
                                         % (d / "a.png", d / "a.wav", d / "b.png", d / "b.wav"))
            r = subprocess.run([str(ROOT / "video" / "mkvideo"), str(d / "plan.json"), str(d / "out.mp4")], capture_output=True, text=True, timeout=120)
            self.assertEqual(r.returncode, 0, r.stderr)
            self.assertTrue((d / "out.mp4").stat().st_size > 5000)
            vtt = (d / "out.vtt").read_text()
            self.assertIn("00:00:00.000 --> 00:00:02.000", vtt)   # 1.5 s audio + 0.5 s pad
            self.assertIn("00:00:02.000 --> 00:00:03.500", vtt)   # 1.0 s audio + 0.5 s pad
            self.assertIn("Second caption.", vtt)
            info = subprocess.run(["afinfo", str(d / "out.mp4")], capture_output=True, text=True).stdout
            self.assertIn("aac", info)
            secs = float(info.split("estimated duration:")[1].split()[0])
            self.assertAlmostEqual(secs, 3.5, delta=0.6)


if __name__ == "__main__":
    unittest.main()
