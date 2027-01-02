<p align="right"><strong>English</strong> · <a href="README.es.md">Español</a></p>

# MolChat Agent

[![CI: tests, evidence and Docker](https://github.com/srcacahuate619/moldesign-molchat/actions/workflows/ci.yml/badge.svg?branch=master)](https://github.com/srcacahuate619/moldesign-molchat/actions/workflows/ci.yml?query=branch%3Amaster)
[![License: GPL-3.0-or-later](https://img.shields.io/badge/License-GPL--3.0--or--later-blue.svg)](LICENSE)
[![Voice: Offline TinyASR](https://img.shields.io/badge/Voice-Offline%20TinyASR%20(~33%20MB)-a855f7.svg)](#offline-voice-dictation-tinyasr-native)
[![Platforms: Windows · Linux · Docker](https://img.shields.io/badge/Platforms-Windows%20%C2%B7%20Linux%20%C2%B7%20Docker-3fb950.svg)](#run-the-keyless-workflow-demo)

**Voice or text to an auditable computational chemistry run — with explicit approval boundaries, zero silent writes, and verifiable deliverables.**

MolChat is the standalone agent harness (`GPL-3.0-or-later`) that drives [MolDesign](https://github.com/srcacahuate619/moldesign-app) over a strict host bridge (`SSE` + `postMessage` + loopback HTTP). It turns a spoken or typed hypothesis about candidate molecules into a structured plan, coordinates docking and audits in MolDesign under explicit approval modes, and produces a deterministic lab notebook (`.md` / `.pdf`) and SHA-256 delivery ZIP.

**▶ [Watch the 3-minute demo](https://www.youtube.com/watch?v=luRIXlqWy6I)** · **[Reliability benchmark](benchmarks/README.md)** · **[Host action contract](docs/HOST_CONTRACT.md)** · [Hackathon kit](kit/en/HACKATHON.md) · [Architecture](docs/ARQUITECTURA.md) · [CI](https://github.com/srcacahuate619/moldesign-molchat/actions/workflows/ci.yml)

<p align="center">
  <img src="docs/media/molchat-voice-eval.gif" alt="MolChat 1.0.4 autopilot driving MolDesign Evaluation from offline voice dictation" width="880" />
  <br />
  <sub><em>MolChat 1.0.4 driving MolDesign's Evaluation tab from offline voice dictation (TinyASR): animated autopilot frame, live candidate loading (Ibuprofen → Fluoxetine), AutoDock Vina + PoseBusters checks on verified target 8T69 (VMAT2).</em></sub>
</p>

---

## What's new in 1.0.4

- **Native offline voice dictation (`TinyASR` via `ctypes`, ~33 MB):** runs locally through `libtinyasr.so` (Linux), `tinyasr.dll` (Windows), or `libtinyasr.dylib` (macOS) with Silero VAD and a multilingual model (`en-es-it-pt.tzf`) — **no cloud audio, no browser speech API, no Node.js runtime**. The shared library's SHA-256 is verified against `<library>.sha256` before loading.
- **Chemical Normalizer v2.1 & synchronized mic permissions:** repairs spoken chemical, drug, and target terms during live 16 kHz PCM streaming + full-context final pass; microphone access is strictly opt-in, synchronized across the Mic menu, Settings, and host (`403` enforced server-side when off, active stream aborted on revoke).
- **Three explicit execution modes (`Ask Review` · `Assisted` · `Turbo`):** adds the balanced **Assisted** tier (auto-runs safe local UI steps while still asking before multi-step plans or external downloads), a compact floating mode notch above Send, and a dismissible Turbo banner.
- **Evaluation-tab vs host-driven Batch routing:** respects explicit *"in the Evaluation tab"* requests (running sequentially without inventing a score threshold when none was asked, with honest no-threshold labels and single-button notebook PDF download) while supporting full host-driven **Batch** cohorts for larger screens.
- **Reliable first-attempt receptor selection & WebKitGTK SSE stability:** resolves private (*Tus receptores*) and catalog receptors cleanly on the first try, deduplicates notebook download modals, surfaces critical scientific warnings proactively, and flushes SSE streams periodically so Linux WebKitGTK never stalls.

<p align="center">
  <img src="docs/media/fig-voice-and-modes.svg" alt="MolChat 1.0.4 offline voice pipeline and three explicit approval modes" width="880" />
</p>

---

## Measured verification & benchmark evidence

Every count below comes directly from this repository's CI matrix (`Python 3.11` & `3.12`, `Node 22`, offline `Docker --network none`) and published hash-verified artifacts (`benchmarks/verify_artifacts.py`):

<p align="center">
  <img src="docs/media/fig-verification-suite.svg" alt="MolChat 1.0.4 measured verification matrix" width="880" />
</p>

| Evidence | Measured result | Reproduce / inspect |
|---|---|---|
| **Python suite (`pytest`)** | **1,299** tests collected (`67` voice tests; 9/9 CI jobs green) | `PYTHONPATH=src:. pytest -q` |
| **UI & bridge tests (`Vitest`)** | **25** test files · **148/148** passed | `npm --prefix ui test` |
| **Adapter conformance** | **126/126** passed across MolDesign & Molcy contracts | `PYTHONPATH=src:. python -m conformance.runner` |
| **Keyless harness benchmark** | **220/220** checks in each of 3 repetitions | `python benchmarks/run_benchmark.py` |
| **Live Muse Spark (initial)** | **68/72** task contracts (easy `24/24`, moderate `24/24`, hard `20/24`) | [36 prompts & every outcome](benchmarks/RESULTS.md) |
| **Follow-up after findings** | **6/6** targeted trials (corrected empty-search criterion & time-budget schema) | [Failures & corrections](benchmarks/FINDINGS.md) |
| **Published evidence integrity** | **144** artifact files SHA-256 verified · `0` errors · **104** provenance entries | `python benchmarks/verify_artifacts.py` · `python scripts/check_provenance.py` |
| **Two real VMAT2 campaigns** | Both: 2 docked, 1 skipped; real audit, video & complete ZIP | [Campaign 1](benchmarks/published/capsule/README.md) · [Campaign 2](benchmarks/published/capsule-reproduction/README.md) |
| **Closing integration check** | **16/16** assertions on corrected source, explicit time limits & no writes before approval | [Final delivery & retained failed attempt](benchmarks/published/release-check/README.md) |

**Honest limits:** scripted tests measure harness behaviour and live trials measure fixed model tasks. The two VMAT2 campaigns repeat one environment and protocol; they are not independent scientific replications. MolChat never computes affinities itself — all scores and physical checks come from MolDesign (AutoDock Vina + PoseBusters), and Vina scores do not prove biological activity or potency.

### Live evaluation & deliverable snapshots

<p align="center">
  <img src="benchmarks/published/figures/live-by-difficulty.svg" alt="Initial Muse Spark task-contract results: easy 24/24, moderate 24/24, hard 20/24" width="435" />
  <img src="benchmarks/published/figures/live-latency.svg" alt="Wall time per live prompt, including model requests, tools and network time" width="435" />
</p>

> Initial Muse Spark scores are preserved intact, including the four failures that exposed an evaluator bug and a missing time-budget field (the `6/6` follow-up is kept separate). Wall times reflect live model + tool + network latency, not docking speed.

<p align="center">
  <img src="benchmarks/published/release-check/screenshots/03-stop.png" alt="Actual MolChat table: aspirin did not qualify, ketanserin met the rule, valbenazine was not evaluated" width="840" />
  <br />
  <sub><em>Actual capture from the corrected VMAT2 integration run: ketanserin met both score and PoseBusters checks, so valbenazine was skipped and marked <strong>not evaluated</strong>. <a href="benchmarks/published/release-check/README.md">Full approval &amp; notebook captures</a> · <a href="benchmarks/published/release-check/delivery.zip">Original delivery ZIP</a> · <a href="kit/vmat2-run/">Recorded VMAT2 ZIP</a></em></sub>
</p>

---

## Offline voice dictation (TinyASR native)

MolChat supports live speech-to-text without sending audio off the machine (`src/molchat_agent/voice/tinyasr_native.py` + `normalizer.py`):

1. **Zero external runtime:** loads the platform shared library (`libtinyasr.so`, `tinyasr.dll`, or `libtinyasr.dylib`) directly via Python `ctypes` on a dedicated worker thread.
2. **Integrity checked on load:** refuses to load the binary unless its SHA-256 matches `<library>.sha256` inside `MOLCHAT_TINYASR_DIR` (default `~/.molchat/tinyasr`).
3. **Host-enforced consent:** dictation stays off until explicitly enabled in Settings or the Mic permission menu; disabling it returns `403` on voice endpoints and aborts any active stream.
4. **Honest degradation:** on clean clones without `tinyasr` assets, `/v1/capabilities` reports `stt: "none"` and transcription routes return `501` instead of silently falling back to a remote API.

---

## Start here

| If you want to… | Go to |
|---|---|
| Run MolChat inside MolDesign on Windows or Linux with real docking & offline voice | [MolDesign repository](https://github.com/srcacahuate619/moldesign-app) · [Getting started](kit/en/GETTING_STARTED.md) |
| Inspect the approved-once workflow without API keys or MolDesign | [Run the keyless workflow demo](#run-the-keyless-workflow-demo) |
| Read the host bridge (`SSE` + `postMessage`) or add a new tool / platform adapter | [Host contract](docs/HOST_CONTRACT.md) · [Extending MolChat](kit/en/EXTENDING.md) |
| See the Meta hackathon write-up, Muse Spark logs & frozen handoff | [Hackathon kit](kit/en/HACKATHON.md) · [Submission](kit/en/SUBMISSION.md) · [Frozen handoff](kit/FINAL_RELEASE.md) |
| Open the standalone chat UI locally | [Build and open the UI](#build-and-open-the-ui) |

## Run the keyless workflow demo

Use **Python 3.11 or 3.12** (covered by CI) from a fresh clone:

```sh
git clone https://github.com/srcacahuate619/moldesign-molchat.git
cd moldesign-molchat
python -m venv .venv
# Activate: source .venv/bin/activate (Linux/macOS) or .\.venv\Scripts\Activate.ps1 (PowerShell)
python -m pip install -e ".[dev]"
python -c "from pathlib import Path; Path('reports').mkdir(exist_ok=True)"
python -m pytest -q --basetemp=reports/judge-demo tests/server/test_workflow_chat.py
```

The test drives the hosted chat API with a scripted model response and simulated MolDesign host: wrong digests are rejected, valid approvals execute once, failed molecules are recorded, and execution stops before the third candidate. Inspect `reports/judge-demo/**/salida/**/entrega.zip` (`cuaderno/cuaderno.md` and `MANIFEST.json`). Full local suite: `PYTHONPATH=src:. python -m pytest -q`.

The optional [standalone Docker image](benchmarks/README.md#optional-container) verifies the sidecar health check and 3-repetition synthetic benchmark under `--network none` with no credentials.

## Build and open the UI

Requires **Node.js 22.12+** in the same virtual environment (or `pip install -e ".[server]"`):

```sh
npm --prefix ui ci
npm --prefix ui run build
MOLCHAT_PROVIDER=fake python -m molchat_agent serve --ui-dist ui/dist
```

*(PowerShell: `$env:MOLCHAT_PROVIDER = 'fake'; python -m molchat_agent serve --ui-dist ui/dist`.)*

Open <http://127.0.0.1:8771>, paste the printed session token, and try **List receptors** in the Plans tab. See [Sidecar & API](docs/SIDECAR.md).

## Build and verify the vendorizable bundle

```sh
python -m pip install build
python -m build
python scripts/make_manifest.py --write
python scripts/make_manifest.py --check dist/molchat-vendorizable
```

---

## Project boundary & licensing

MolChat (`GPL-3.0-or-later`) is developed and distributed as a standalone program; [MolDesign](https://github.com/srcacahuate619/moldesign-app) stages it verbatim by manifest commit and communicates with it strictly over local HTTP and iframe messages. Reused code and dated contributions are tracked in [PROVENANCE.md](PROVENANCE.md) and [kit/en/HACKATHON.md](kit/en/HACKATHON.md#what-was-built-during-the-event-and-what-wasnt).

[Release & compatibility guide](docs/RELEASES.md) · [Security](docs/SEGURIDAD.md) · [Provenance](PROVENANCE.md) · [License (GPL-3.0-or-later)](LICENSE) · [Citation](CITATION.cff)
