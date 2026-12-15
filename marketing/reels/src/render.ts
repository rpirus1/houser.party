/**
 * Renders the reels (MKT-01) to MP4, with no new dependency:
 *  1. Astro's dev server (in-process) serves the home page, for the site's CSS and fonts, and the
 *     real Star driver (`/src/lib/star-motion.ts`, transformed by Vite).
 *  2. The page's clock is Playwright's fake one, stepped exactly one frame (1/30 s) at a time, so
 *     the driver draws every frame on the beat however slow the screenshot is.
 *  3. Each frame is screenshot as JPEG and encoded to H.264 by WebCodecs' `VideoEncoder` in a
 *     second page (Chromium encodes H.264 in a secure context; `file://` is one).
 *  4. `mp4.ts` writes the samples into an MP4.
 * Stills (`stillPositions`) are PNGs of single beat positions, for review and as covers.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Browser, Page } from '@playwright/test';
import { dev } from 'astro';
import { mp4, type Sample } from './mp4';
import { REEL, reels, type FrameState, type ReelSpec } from './reels';

const STAR_MOTION_URL = '/src/lib/star-motion.ts';

/** In the page: put the reel in place and start the driver on its Star. */
async function setup(spec: Pick<ReelSpec, 'html' | 'shapes' | 'motion'> & { url: string }) {
  document.body.innerHTML = spec.html;
  document.body.removeAttribute('class');
  await Promise.all([
    document.fonts.load("800 100px 'Houser Display'"),
    document.fonts.load('700 40px Inter'),
    document.fonts.load('600 34px Inter'),
  ]);
  const svg = document.getElementById('star-svg') as SVGSVGElement | null;
  if (!svg) throw new Error('no #star-svg');
  const mod = (await import(/* @vite-ignore */ spec.url)) as {
    startStarMotion: (s: SVGSVGElement, shapes: unknown, o: unknown) => unknown;
  };
  mod.startStarMotion(svg, spec.shapes, spec.motion);
}

/** In the page: show one frame's words, and move CSS animations (ink fades) on by `dt` ms. */
function apply([state, dt]: [FrameState, number]) {
  for (const [id, layer] of Object.entries(state)) {
    const el = document.getElementById(id);
    if (!el) continue;
    if (layer.opacity !== undefined) el.style.opacity = layer.opacity.toFixed(3);
    if (layer.transform !== undefined) el.style.transform = layer.transform;
    const target = document.getElementById(`${id}-t`) ?? el;
    if (layer.text !== undefined && target.textContent !== layer.text)
      target.textContent = layer.text;
  }
  for (const a of document.getAnimations()) {
    if (a.playState === 'finished') continue;
    a.pause();
    a.currentTime = Number(a.currentTime ?? 0) + dt;
  }
}

/** In the encoder page: an H.264 encoder that keeps its output until drained. */
function startEncoder([width, height, fps]: [number, number, number]) {
  type Out = { key: boolean; ts: number; data: string };
  const w = window as unknown as {
    enc: VideoEncoder;
    out: Out[];
    desc: string | null;
    err: string | null;
  };
  const b64 = (u: Uint8Array) => {
    let s = '';
    for (let i = 0; i < u.length; i += 0x8000)
      s += String.fromCharCode(...u.subarray(i, i + 0x8000));
    return btoa(s);
  };
  w.out = [];
  w.desc = null;
  w.err = null;
  w.enc = new VideoEncoder({
    output: (chunk, meta) => {
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      w.out.push({ key: chunk.type === 'key', ts: chunk.timestamp, data: b64(data) });
      const d = meta?.decoderConfig?.description;
      if (d && !w.desc)
        w.desc = b64(
          ArrayBuffer.isView(d)
            ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength)
            : new Uint8Array(d),
        );
    },
    error: (e) => (w.err = String(e)),
  });
  w.enc.configure({
    codec: 'avc1.640028',
    width,
    height,
    framerate: fps,
    bitrate: 10_000_000,
    avc: { format: 'avc' },
    latencyMode: 'quality',
  });
}

async function encodeFrame([jpeg, i, fps]: [string, number, number]) {
  const w = window as unknown as { enc: VideoEncoder };
  const blob = await (await fetch(`data:image/jpeg;base64,${jpeg}`)).blob();
  const bmp = await createImageBitmap(blob);
  const frame = new VideoFrame(bmp, {
    timestamp: Math.round((i * 1e6) / fps),
    duration: Math.round(1e6 / fps),
  });
  w.enc.encode(frame, { keyFrame: i % (fps * 2) === 0 });
  frame.close();
  bmp.close();
  while (w.enc.encodeQueueSize > 4)
    await new Promise((r) => w.enc.addEventListener('dequeue', r, { once: true }));
}

async function drain(flush: boolean) {
  const w = window as unknown as {
    enc: VideoEncoder;
    out: { key: boolean; ts: number; data: string }[];
    desc: string | null;
    err: string | null;
  };
  if (flush) await w.enc.flush();
  const out = w.out;
  w.out = [];
  return { out, desc: w.desc, err: w.err };
}

const beatMs = 60_000 / REEL.bpm;

async function openReel(browser: Browser, origin: string, spec: ReelSpec): Promise<Page> {
  const ctx = await browser.newContext({
    viewport: { width: REEL.width, height: REEL.height },
    deviceScaleFactor: 1,
  });
  await ctx.clock.install({ time: 0 });
  const page = await ctx.newPage();
  await page.goto(`${origin}/`, { waitUntil: 'load' });
  // The fake clock flows in real time until paused: freeze it before the driver starts, so beat
  // positions follow the frames exactly.
  await page.clock.pauseAt(600_000);
  await page.evaluate('globalThis.__name = (f) => f');
  await page.evaluate(setup, {
    html: spec.html,
    shapes: spec.shapes,
    motion: spec.motion,
    url: STAR_MOTION_URL,
  });
  return page;
}

export interface ReelJob {
  root: string;
  contentDir: string;
  outDir: string;
  /** Render only stills at these beat positions (no video). */
  stillPositions?: number[];
  only?: string[];
}

export async function renderReels(browser: Browser, job: ReelJob) {
  const server = await dev({
    root: job.root,
    logLevel: 'error',
    devToolbar: { enabled: false },
    server: { port: 4399, host: '127.0.0.1' },
  });
  const origin = `http://127.0.0.1:${server.address.port}`;
  try {
    await mkdir(job.outDir, { recursive: true });
    for (const spec of reels(job.contentDir)) {
      if (job.only?.length && !job.only.some((o) => spec.slug.includes(o))) continue;
      const page = await openReel(browser, origin, spec);
      const frames = Math.round(((spec.end - spec.start) * 60 * REEL.fps) / REEL.bpm);
      // Frame i is at beat position start + i frames; the driver's clock began at position 1.
      const positionOf = (i: number) => spec.start + (i / REEL.fps) * (REEL.bpm / 60);
      const msOf = (i: number) => Math.round((spec.start - 1) * beatMs + (i * 1000) / REEL.fps);
      const shot = (type: 'png' | 'jpeg') =>
        page.screenshot({ type, ...(type === 'jpeg' ? { quality: 92 } : {}) });
      let elapsed = 0;
      const stepTo = async (i: number) => {
        const target = msOf(i);
        if (target > elapsed) await page.clock.runFor(target - elapsed);
        const dt = target - elapsed;
        elapsed = target;
        await page.evaluate(apply, [spec.frame(positionOf(i)), dt] as [FrameState, number]);
      };

      if (job.stillPositions) {
        for (const p of job.stillPositions) {
          await stepTo(Math.round(((p - spec.start) * 60 * REEL.fps) / REEL.bpm));
          const file = join(job.outDir, `${spec.slug}-at-${p}.png`);
          await writeFile(file, await shot('png'));
          console.log(`wrote ${file}`);
        }
        await page.context().close();
        continue;
      }

      const encCtx = await browser.newContext();
      const enc = await encCtx.newPage();
      const blank = join(tmpdir(), 'houser-reel-encoder.html');
      await writeFile(blank, '<!doctype html><title>encoder</title>');
      await enc.goto(pathToFileURL(blank).href);
      await enc.evaluate('globalThis.__name = (f) => f');
      await enc.evaluate(startEncoder, [REEL.width, REEL.height, REEL.fps] as [
        number,
        number,
        number,
      ]);
      const samples: Sample[] = [];
      let desc: string | null = null;
      let lastTs = -1;
      const collect = async (flush: boolean) => {
        const r = await enc.evaluate(drain, flush);
        if (r.err) throw new Error(`encoder: ${r.err}`);
        desc ??= r.desc;
        for (const c of r.out) {
          if (c.ts <= lastTs) throw new Error('encoder reordered frames (B-frames): not supported');
          lastTs = c.ts;
          samples.push({ key: c.key, data: Buffer.from(c.data, 'base64') });
        }
      };
      const started = Date.now();
      for (let i = 0; i < frames; i++) {
        await stepTo(i);
        const jpeg = (await shot('jpeg')).toString('base64');
        await enc.evaluate(encodeFrame, [jpeg, i, REEL.fps] as [string, number, number]);
        if (i % 60 === 59) {
          await collect(false);
          console.log(
            `${spec.slug}: ${i + 1}/${frames} frames (${Math.round((Date.now() - started) / 1000)} s)`,
          );
        }
      }
      await collect(true);
      if (!desc) throw new Error('encoder gave no avcC description');
      if (samples.length !== frames)
        throw new Error(`expected ${frames} frames, got ${samples.length}`);
      const file = join(job.outDir, `${spec.slug}.mp4`);
      await writeFile(
        file,
        mp4(samples, {
          width: REEL.width,
          height: REEL.height,
          fps: REEL.fps,
          avcC: Buffer.from(desc, 'base64'),
        }),
      );
      console.log(`wrote ${file} (${frames} frames, ${(frames / REEL.fps).toFixed(1)} s)`);
      await encCtx.close();
      await page.context().close();
    }
  } finally {
    await server.stop();
  }
}
