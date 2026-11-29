"""Regenerate the sidebar's two transparent spinner assets (Pillow with WebP)."""
from math import cos, radians, sin
from pathlib import Path

from PIL import Image, ImageDraw

icons = Path(__file__).resolve().parents[1] / "mods/worktree-sidebar/icons"
size, frames, period = 192, 54, 900
center, radius, stroke = size / 2, 76, 26
durations = [round((i + 1) * period / frames) - round(i * period / frames) for i in range(frames)]

for theme, color in [("dark", "#e2e2e2"), ("light", "#242424")]:
    sequence = []
    for i in range(frames):
        angle = 360 * i / frames - 90
        start, end = angle + 0.12 * 360, angle + 360
        mask = Image.new("L", (size, size))
        draw = ImageDraw.Draw(mask)
        outer = radius + stroke / 2
        draw.arc((center - outer, center - outer, center + outer, center + outer),
                 start, end, 255, width=stroke)
        for tip in (start, end):
            x, y = center + radius * cos(radians(tip)), center + radius * sin(radians(tip))
            draw.ellipse((x - stroke / 2, y - stroke / 2, x + stroke / 2, y + stroke / 2), fill=255)
        frame = Image.new("RGBA", (36, 36), color)
        frame.putalpha(mask.resize(frame.size, Image.Resampling.LANCZOS))
        sequence.append(frame)
    sequence[0].save(icons / f"working-{theme}.webp", save_all=True, append_images=sequence[1:],
                     lossless=True, duration=durations, loop=0)
