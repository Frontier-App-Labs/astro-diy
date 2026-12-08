# Astro Face

Astro Face turns a touchscreen into a local interface for an OpenClaw agent. The face animates during a conversation. Text, progress cards, follow-up questions, timers and captions stay on the same screen. Optional integrations add voice input and output, a local camera, and Home Assistant status and views.

This is the source-available software for the personal Astro build. Frontier's files are covered by the [repository license](../LICENSE). Upstream software, models and fonts retain their own terms. This package contains no gateway account, device identity, household state, model weights or paid service.

## Try it without accounts or hardware

Install [Node.js](https://nodejs.org/en/download) **22.19 or newer** with npm. Check with `node --version` and `npm --version`. Download or clone this repository and open a terminal in its `software` directory.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm test
npm run demo
```

Open [the local demo](http://127.0.0.1:4173/) on the same computer. It plays a synthetic conversation. [The workbench example](http://127.0.0.1:4173/?scenario=workbench) shows an activity update. Both work offline after dependency installation. Preview mode does not contact OpenClaw or Home Assistant, and does not use your microphone, cameras or speech service. Stop the server with Ctrl+C. You can run `npm run replay` to read the synthesized state transitions in the terminal.

## Connect your own OpenClaw

1. Install OpenClaw on the Astro device or another machine you control. Follow [OpenClaw installation](https://docs.openclaw.ai/install) and [gateway configuration](https://docs.openclaw.ai/gateway/configuration). Configure a supported cloud or local model with OpenClaw. Provider keys belong in its configuration. Local model performance depends on the model and host.
2. On the Astro device, run `bin/configure gateway`. Enter the WebSocket URL from your gateway configuration and its pairing token when applicable. Use `wss://` for another host or a protected tunnel to a loopback socket. For a standard local configuration, the address is commonly `ws://127.0.0.1:18789`. The configuration utility requires Python 3 and prompts privately for the token.
3. Run `npm run pair`. Approve the displayed request on the gateway you administer, following [OpenClaw device pairing](https://docs.openclaw.ai/gateway/pairing). A new key pair is created on this device. Confirm the displayed device with your gateway before approving it.
4. Stop any running preview, run `npm start` and open [Astro Face](http://127.0.0.1:4173/). Type a question. Astro creates a dedicated conversation by default. Setting `ASTRO_FACE_SESSION=main` explicitly selects the gateway's main conversation and can expose its existing history on the display. Keep the default on a shared counter.

The shipped gateway client and protocol libraries are pinned to `2026.11.6`. Match the server's supported protocol when pairing. The UI can display approval requests and answer follow-up questions. Administrative approvals remain on your gateway. Cloud inference and speech can incur costs under your own provider accounts.

## Optional features

| Feature | How to configure it | What is shared |
| --- | --- | --- |
| Home Assistant | Install your own [Home Assistant](https://www.home-assistant.io/installation/), and open its **User profile → Security** page to create a [long-lived access token](https://www.home-assistant.io/docs/authentication/). Run `bin/configure home` and enter your own base URL and token. A local default is `http://127.0.0.1:8123`. Restart Astro. | The bridge reads available entity states for thermostat, weather, air quality, timers and doorbell notifications. A timer request can create, start or cancel Home Assistant timers subject to the token's permissions. For other device actions, separately authorize the appropriate tools in your OpenClaw configuration. |
| Tap to talk | Run `bin/configure stt`. Enter a full OpenAI-compatible transcription endpoint, the desired model and any token. On Linux, install PipeWire's `pw-record` and select the intended default microphone. | When you tap the face, the bridge sends the captured utterance to that endpoint. No mic is opened with empty settings. |
| Voice and lip sync | Run `bin/configure tts` with a full OpenAI-compatible speech endpoint that returns 16-bit PCM WAV. Specify a voice that service provides. On Linux, install `pw-play` and choose the default output. | Assistant reply text goes to that endpoint. Audio is played locally and drives the animated mouth. |
| Wake phrase and interruption | Run `bin/configure wake`. Choose **local** or **service** detection. For interruptions during speech, use local detection and enable `bin/configure echo` on a PipeWire device that supports echo cancellation. | Local mode checks candidate audio on the device. Service mode sends candidate clips to your transcription service. An addressed request uses the configured transcription service when available. |
| Slow-response notices | Run `bin/configure acknowledge` to enable spoken updates on slow voice requests. | The configured speech service renders short status phrases. Fast replies skip the notice. |
| Local camera | Run `bin/configure camera` to allow detection. USB cameras use Video4Linux and FFmpeg. A Pi camera uses `rpicam-hello` and `rpicam-still`. | A user-requested picture stays in memory and can be attached to the next agent message. The camera is not scanned by default. |
| Home cameras | After configuring Home Assistant, run `bin/configure home-cameras`. Choose separately whether motion may open live views automatically. | Doorbell images and supported WebRTC streams appear on the display. Their auth and network route are controlled by your Home Assistant installation. |

Restart the bridge after configuration changes. Keep service accounts scoped to the entities and actions you wish to expose. Apply your gateway's approval policies for other tools and home-control actions.

## Local wake setup

Local wake is optional. A fresh install and the offline demos do not open a microphone. On Linux, install PipeWire with `pw-record` and `pw-play` and select the intended microphone and speaker. Use Python with `venv` support. The default configuration directory is `~/.config/astro-diy`. These commands also respect a custom configuration path.

```sh
cfg="${ASTRO_FACE_CONFIG_DIR:-${XDG_CONFIG_HOME:-$HOME/.config}/astro-diy}"
(umask 077 && mkdir -p "$cfg/hear" && python3 -m venv "$cfg/hear/env")
"$cfg/hear/env/bin/python" -m pip install vosk
```

Download **vosk-model-small-en-us-0.15** from the [Vosk model catalog](https://alphacephei.com/vosk/models). Extract it so the file `$cfg/hear/vosk-model-small-en-us-0.15/am/final.mdl` exists. Run `bin/configure wake`, select **local**, and restart the bridge. Say **“Astro”** or **“Hey Astro.”** If the worker is starting or recovering, local mode waits. It never hands an unrecognized room clip to the transcription service. After a wake, the request goes to configured transcription. When that service is unavailable the local model can transcribe the request. Commands sent to OpenClaw still require a gateway connection.

For interruption during a reply, enable `bin/configure echo`. Astro briefly pauses playback to check a likely voice on the echo-cancelled input. A confirmed name stops that reply and opens listening. An unrelated sound lets playback continue. Room acoustics and speech volume affect recognition.

**Optional voice activity detection.** Install `numpy` and `onnxruntime` in the same Python environment. The worker expects the `silero_vad_v6.onnx` variant shipped with [faster-whisper 1.2.1](https://github.com/SYSTRAN/faster-whisper/tree/v1.2.1/faster_whisper/assets), with `input`, `h` and `c` inputs. Save it as `$cfg/hear/silero_vad.onnx` and run `bin/configure vad`. The bridge uses microphone levels when local voice activity detection is disabled. No weights are bundled or downloaded by the bridge.

**Spoken status.** After six seconds, a gateway-accepted spoken request can receive one short update if its reply has not started. A model-specific update follows an explicit gateway startup or waiting status. These events cannot establish whether model weights were evicted. Local wake-model loading appears separately on the screen.

## Start the kiosk

For a new Pi, use [Raspberry Pi Imager](https://www.raspberrypi.com/software/) to install Raspberry Pi OS (64-bit) with the desktop on your chosen boot medium. Select the target carefully because imaging erases it. Finish first boot with your own local account, then run the account-free demo above to check the display and touchscreen.

On Raspberry Pi OS Desktop with Chromium, run `bin/astro` from this directory to open a dedicated full-screen window. Install `curl` for startup checks. On Wayland, `wlr-randr` can provide the screen size and scaling. On another OS, open the local URL in a regular browser. Use `bin/astro welcome` or `bin/astro workbench` for a full-screen offline preview. These start a separate bridge and browser profile under the `preview` subdirectory, without reading the paired device’s settings. The live window defaults to port 4173 (`ASTRO_FACE_PORT`) and the preview to 4174 (`ASTRO_PREVIEW_PORT`). The launcher refuses to open a port already serving the other mode. Use `ASTRO_DEVICE_NAME` to choose how this Astro appears at pairing time.

## Data and access

The web server listens on IPv4 loopback. Browser commands require a matching local origin, and the server rejects other hostnames. The app serves its own fonts and has no analytics. Other local processes running as you have the same trust level as you. Avoid exposing this HTTP port through a proxy or port forward to untrusted users.

Configuration and credentials go under `${XDG_CONFIG_HOME:-~/.config}/astro-diy`. Set `ASTRO_FACE_CONFIG_DIR` to use another private location outside this checkout. The configuration helper creates an owner-only directory and mode-0600 files. It does not print tokens. Remove the corresponding local configuration file to disable a service. Revoke tokens or paired devices at the source when retiring an installation. Do not share this directory, browser profiles or logs.

The optional developer recorder (`bridge/bin/record.mjs`) writes only when invoked, in a separately created local gateway session. Gateway broadcasts must identify this conversation or its known active run. Each saved question from the gateway’s shared list must identify this conversation. Output stays under the private configuration directory. It may contain conversation text and tool results. The web preview and default terminal replay load only the bundled scripts. To intentionally print one of your own recordings in a private terminal, run `npm run replay -- --recorded NAME`. Never publish a recording or copy it into the sample scenarios. The distributed fixtures were written specifically for this package.

## Reproduce the checks

`npm test` checks an actual local server and WebSocket connection, both sample runs, conversation isolation on screen and in a saved recording, browser origin enforcement, fresh-device privacy defaults, generated file permissions, wake matching, Home Assistant state interpretation, local timer parsing and speech/mouth handling. Two simulated loopback services additionally verify a Home Assistant authentication/state exchange and a signed handshake through the official OpenClaw gateway client. The tests use a disposable configuration directory and no live accounts. A physical mic, speaker, touch panel, camera, actual Home Assistant device, and your chosen model still need an installation-specific test.

`web/core/fonts/` includes the upstream Atkinson Hyperlegible Next and Noto Emoji notices and licenses.
