# Melody in Frame — Your Melody

[![make.fun · u-akun-cuan-melody-in-frame-show-your-symphony-de85daa2](https://make.fun/badge/u-akun-cuan-melody-in-frame-show-your-symphony-de85daa2.svg)](https://make.fun/bounty/u-akun-cuan-melody-in-frame-show-your-symphony-de85daa2?utm_source=github&utm_medium=readme&utm_campaign=u-akun-cuan-melody-in-frame-show-your-symphony-de85daa2)
[![rank](https://make.fun/badge/u-akun-cuan-melody-in-frame-show-your-symphony-de85daa2/naplex666/makefun-melody-in-frame/rank.svg)](https://make.fun/bounty/u-akun-cuan-melody-in-frame-show-your-symphony-de85daa2/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-akun-cuan-melody-in-frame-show-your-symphony-de85daa2)
[![reward](https://make.fun/badge/u-akun-cuan-melody-in-frame-show-your-symphony-de85daa2/naplex666/makefun-melody-in-frame/reward.svg)](https://make.fun/bounty/u-akun-cuan-melody-in-frame-show-your-symphony-de85daa2?utm_source=github&utm_medium=readme&utm_campaign=u-akun-cuan-melody-in-frame-show-your-symphony-de85daa2)

Entry for [Melody in Frame — Show Your Symphony](https://make.fun/bounty/u-akun-cuan-melody-in-frame-show-your-symphony-de85daa2) (make.fun, $10 USDC, 8 places).

A 1024×1024 poster of the wallet's own melody: eight notes derived from the
Keccak-256 hash of the wallet address, drawn on a five-line staff with a
treble clef, under a gold **367** badge (Melody No. 367 = Prelude Pass #367).

## How it works

- The wallet address `0xE1F0379D23542E54e387d28811490a9bD8b33772` is hashed with
  Keccak-256 (implemented from scratch in `main.ts`, Keccak-f[1600]).
- Note *i* = `SCALE[hash[i] % 10]` over the C-major pentatonic
  `[C4, D4, E4, G4, A4, C5, D5, E5, G5, A5]`; rhythm is half a beat when
  `hash[8+i]` is even, one beat otherwise.
- Result: **G5 E4 A4 G4 G5 D4 A4 D4**, rhythms **1/2 1 1/2 1 1/2 1 1/2 1/2**
  (5.5 beats at 0.45 s/beat = 2.475 s). The program throws if the hash or the
  derived melody ever differs, so a wrong implementation can never ship.

## Run

```sh
node main.ts   # Node >= 22, no dependencies, no network
```

Writes `/output/entry.png` (1024×1024 RGB PNG, deterministic — repeated runs
produce byte-identical output).

## Design

- **Field:** dark navy with a thin gold double frame.
- **Badge:** gold rounded rectangle, navy **367** with a small `MELODY No.`
  label — the number is the subject, so it gets the highest contrast on the
  poster (navy on gold).
- **Staff panel:** ivory card, five staff lines, treble clef with its spiral
  centred on the G4 line, tilted note heads, stems up except the two high G5s
  (stems down), note names and beat labels under every note, and a tempo strip
  (`1 BEAT = 0.45 S • TOTAL 5.5 BEATS (2.475 S)`).
- **Footer:** two lines — `ZEC3ON.AI — SYMPHONY Prelude • Melody No. 367` and
  the full wallet address in gold.
- **Rendering:** every shape and letter is rasterised at 4× supersampling and
  box-downsampled, so edges and text are smoothly anti-aliased without any
  font files. The letterforms are a small stroke font defined in `main.ts`;
  the PNG is encoded with zlib deflate (Sub filter, level 9).

## Verification

See `VERIFICATION.md` — render run, Keccak check, melody check, PNG size and
hash, determinism (two runs, identical bytes), and the visual comparison
against the v1 entry.

## License

MIT — see `LICENSE`.
