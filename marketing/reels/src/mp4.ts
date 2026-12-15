/**
 * A minimal MP4 writer for one H.264 video track (MKT-01 reels): enough for Instagram and every
 * player, with `moov` before `mdat` ("fast start"). The samples come from WebCodecs'
 * `VideoEncoder` in `avc` format (length-prefixed NAL units) and its `avcC` description, so no
 * video library is needed. No audio track: the reels are silent and get music in the app.
 */

export interface Sample {
  data: Uint8Array;
  key: boolean;
}

const u32 = (n: number) => {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n);
  return b;
};
const u16 = (n: number) => {
  const b = new Uint8Array(2);
  new DataView(b.buffer).setUint16(0, n);
  return b;
};
const ascii = (s: string) => new Uint8Array([...s].map((c) => c.charCodeAt(0)));
const zeros = (n: number) => new Uint8Array(n);

function cat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

function box(type: string, ...body: Uint8Array[]): Uint8Array {
  const inner = cat(body);
  return cat([u32(8 + inner.length), ascii(type), inner]);
}
/** A "full box": version and flags first. */
const full = (type: string, version: number, flags: number, ...body: Uint8Array[]) =>
  box(
    type,
    new Uint8Array([version, (flags >> 16) & 255, (flags >> 8) & 255, flags & 255]),
    ...body,
  );

const MATRIX = cat([0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000].map(u32));

export interface Mp4Options {
  width: number;
  height: number;
  fps: number;
  /** The encoder's `decoderConfig.description` (an `avcC` record). */
  avcC: Uint8Array;
}

/** One MP4 file: ftyp, moov (with the sample tables), mdat. */
export function mp4(samples: readonly Sample[], o: Mp4Options): Uint8Array {
  const scale = o.fps * 1000;
  const delta = 1000;
  const n = samples.length;
  const durMs = Math.round((n * 1000) / o.fps);
  const ftyp = box('ftyp', ascii('isom'), u32(0x200), ascii('isomiso2avc1mp41'));

  const moovWith = (chunkOffset: number) => {
    const avc1 = box(
      'avc1',
      zeros(6),
      u16(1), // data reference index
      zeros(16),
      u16(o.width),
      u16(o.height),
      u32(0x480000),
      u32(0x480000),
      zeros(4),
      u16(1), // frame count
      zeros(32), // compressor name
      u16(0x18), // depth
      u16(0xffff),
      box('avcC', o.avcC),
    );
    const stbl = box(
      'stbl',
      full('stsd', 0, 0, u32(1), avc1),
      full('stts', 0, 0, u32(1), u32(n), u32(delta)),
      full(
        'stss',
        0,
        0,
        u32(samples.filter((s) => s.key).length),
        ...samples.flatMap((s, i) => (s.key ? [u32(i + 1)] : [])),
      ),
      full('stsc', 0, 0, u32(1), u32(1), u32(n), u32(1)),
      full('stsz', 0, 0, u32(0), u32(n), ...samples.map((s) => u32(s.data.length))),
      full('stco', 0, 0, u32(1), u32(chunkOffset)),
    );
    const minf = box(
      'minf',
      full('vmhd', 0, 1, zeros(8)),
      box('dinf', full('dref', 0, 0, u32(1), full('url ', 0, 1))),
      stbl,
    );
    const mdia = box(
      'mdia',
      full('mdhd', 0, 0, u32(0), u32(0), u32(scale), u32(n * delta), u16(0x55c4), u16(0)),
      full('hdlr', 0, 0, u32(0), ascii('vide'), zeros(12), ascii('VideoHandler\0')),
      minf,
    );
    const tkhd = full(
      'tkhd',
      0,
      3, // enabled, in movie
      u32(0),
      u32(0),
      u32(1), // track id
      u32(0),
      u32(durMs),
      zeros(8),
      u16(0), // layer
      u16(0), // alternate group
      u16(0), // volume (video)
      u16(0),
      MATRIX,
      u32(o.width * 0x10000),
      u32(o.height * 0x10000),
    );
    const mvhd = full(
      'mvhd',
      0,
      0,
      u32(0),
      u32(0),
      u32(1000),
      u32(durMs),
      u32(0x10000), // rate 1.0
      u16(0x100), // volume 1.0
      zeros(10),
      MATRIX,
      zeros(24),
      u32(2), // next track id
    );
    return box('moov', mvhd, box('trak', tkhd, mdia));
  };

  const moovSize = moovWith(0).length;
  const offset = ftyp.length + moovSize + 8; // mdat data starts after its header
  const data = cat(samples.map((s) => s.data));
  return cat([ftyp, moovWith(offset), u32(8 + data.length), ascii('mdat'), data]);
}
