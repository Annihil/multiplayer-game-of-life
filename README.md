# Lifegrid

A multiplayer Conway’s Game of Life. Open two tabs to the same server and paint on a shared grid. When three neighbors bring a cell to life, their colors mix.

![Three players sharing a zoomed grid with a live population chart and four pattern controls](docs/multiplayer.png)

## Architecture

One Bun process advances the live grid once per second. Each browser tab draws a local copy and keeps sketches private until the player places them.

```mermaid
flowchart LR
    accTitle: Lifegrid application architecture
    accDescr: Browser tabs exchange actions and board updates with one Bun server. Both sides import the same game rules and protocol.
    Browser["Browser tab · client/<br/>Canvas and local grid"]
    Server["Bun · server/<br/>Live grid and clock"]
    Shared["shared/<br/>Life rules, patterns<br/>and protocol"]
    Browser -->|JSON actions| Server
    Server -->|Binary updates| Browser
    Browser -. imports .-> Shared
    Server -. imports .-> Shared
```

Bun bundles [client/index.html](client/index.html) and its assets with the server. The browser reuses the [Life engine](shared/game.ts) for pattern previews. Live edits and board updates travel over [one WebSocket per tab](#system-flow-and-recovery).

## Project structure

| Directory | Responsibility | Start here |
| --- | --- | --- |
| [client/](client/) | Browser input, sketches and live updates | [main.ts](client/main.ts) wires up the UI. [connection.ts](client/connection.ts) handles WebSockets, reconnects and missed updates. |
| [client/ui/](client/ui/) | Canvas rendering, zoom, pattern previews and the population chart | [render.ts](client/ui/render.ts) repaints changed cells. The page and styles live in [client/](client/), with artwork in [assets/](client/assets/). |
| [server/](server/) | HTTP, multiplayer sessions and the authoritative simulation clock | [index.ts](server/index.ts) runs the service. [actions.ts](server/actions.ts) validates and applies player edits. |
| [shared/](shared/) | Platform-independent code used by both sides | [game.ts](shared/game.ts) defines the rules, [patterns.ts](shared/patterns.ts) defines the shapes and [protocol.ts](shared/protocol.ts) defines messages and binary frames. |
| [tests/](tests/) | Engine, protocol, server and browser tests plus benchmarks | [browser.ts](tests/browser.ts) exercises the app. [bench.ts](tests/bench.ts) compares implementations. |

## Run locally

Use Bun 1.4.5, the version pinned in CI and Docker.

```sh
bun install --frozen-lockfile
bun start
```

Open **http://127.0.0.1:3717**. Use `bun run dev` during development for hot reload. The server reads `HOST` and `PORT` at startup. To play across devices on a trusted network, set `HOST=0.0.0.0` and open the host machine’s LAN address.

### Grid size

Edit [config.json](config.json) in the project root and restart the server. The default is 96 × 54. To try a larger board with the same aspect ratio, use

```json
{
  "width": 192,
  "height": 108
}
```

Use whole numbers, at least 5 columns and 4 rows so every pattern fits. The limit is 65,536 cells, including a 256 × 256 square. [The server](server/config.ts) validates the dimensions before allocating the board and sends them to each browser. Restarting clears the in-memory world.

## Try it in two tabs

1. On the [empty board](docs/lifegrid.png), choose **Launch a Glider**. Watch it cross the grid in both tabs. Use **+** to zoom in, the hand to pan and the percentage to fit the grid.
2. In the second tab, choose **Sketch**. Draw three cells in a row away from the Glider. Only you see the white outlines. Start a stroke on a marked cell to erase it. Select **Place 3 cells** to make a Blinker appear in both tabs.
3. Hover over a pattern or focus it with the keyboard to see how it evolves. Drag to preview a placement, then release to commit. Click or tap for a random spot. A ring marks where your pattern landed.
4. Close one tab and watch the player count change. Reopen it to see the current world.

The grid advances every second. Outside Sketch, clicks and strokes go live immediately. Use arrow keys on the grid to move, Space to paint and Escape to cancel a sketch or pattern drop.

This take-home has no authentication or player roles, so **anyone who connects can clear the grid for everyone**.

The **Clear grid** button in the header asks for confirmation with Cancel focused by default. Clearing removes every live cell but preserves the current generation, player colors and private sketches. It cannot be undone.

### Frontend decisions

- **Private drafts.** A lone cell can die before a player adds its neighbors. Sketch keeps up to 512 cells in a local set while live updates continue underneath. The draft survives a reconnect in the same tab if the board dimensions match. Placing sends one validated batch. Reloading clears the draft.
- **Local navigation.** [Zoom and pan](client/ui/viewport.ts) move each player's view independently. Pointer coordinates map to the entire canvas, with a separate bounds check for the visible area. The backing store is capped at 4,096 pixels per side to limit memory use at 4× zoom.
- **Feedback.** The [desktop chart](client/ui/stats.ts) keeps up to 30 generations. Edits replace the current sample so a long stroke doesn't distort the timeline. [Pattern previews](client/ui/pattern-button.ts) reuse the Life engine to compute four frames once. CSS plays them on hover or focus and respects reduced motion.

## Follow one click through the code

| Step | What happens |
| --- | --- |
| [Input](client/main.ts) | Convert the pointer position to grid coordinates. Send one `placeCell` action or a batch of cell indices during a drag. |
| [Connection](client/connection.ts) | Send actions only while the local grid is synchronized with the server. |
| [Server action](server/actions.ts) | Validate the action and apply the connection’s color. The last edit to a cell wins. |
| [World](shared/game.ts) | Write a packed integer at `y * width + x`. The low 24 bits hold RGB. Bit 24 distinguishes a live black cell from an empty one. |
| [Broadcast](server/index.ts) | Encode the changed cells or a full snapshot, whichever takes fewer bytes. Publish once to all players, including the sender. |
| [Display](client/ui/render.ts) | Apply the update to a local copy of the grid. Repaint changed cells and restore the cells under cursor and pattern previews. |

Patterns use [short rows of text](shared/patterns.ts). A drag centers the shape on the pointer and shifts it inward near the edges so it fits. The client sends the previewed cells in one `placeCells` action on release. A click sends `placePattern` and the server picks a random position. Only `#` cells overwrite the board.

The first click after idle goes out immediately. For the next 50 ms, a set collects unique cells for one batched send. To fill gaps in a fast stroke, the client takes one step per cell along the longer axis and rounds the other coordinate.

### How a generation works

A cell’s next state depends only on itself and its eight neighbors. If none of those inputs changed, the previous result still holds. The [engine](shared/game.ts) uses this property to maintain an **active frontier**, a queue of positions to evaluate on the next tick.

1. Each birth, death or player edit queues that cell and its neighbors. A byte per position prevents duplicates. The queue outlives individual network updates, so several edits between ticks all count.
2. The engine reads the current buffer and writes every queued result into the other buffer. The buffers already agree elsewhere. Swapping after the pass keeps the updates simultaneous.
3. Only changed cells seed the next frontier. If the queue is empty, the server still advances the generation and sends a heartbeat, with zero cell evaluations.

Cells outside the grid count as dead.

- Two live neighbors preserve the current state.
- Three keep a live cell’s color or revive a dead cell using the three neighbors’ average. Each RGB channel is rounded independently. Red, green and blue produce `#555555`.
- All other counts leave the cell dead. The neighbor scan can stop at four.

The engine uses plain data and functions. It has no networking, rendering or timing dependencies.

### Network contract

One Bun process serves the page, `GET /health` and WebSockets at `/ws`. Bun’s built-in pub/sub fits one shared world and avoids an extra runtime dependency. The [protocol](shared/protocol.ts) uses JSON text frames for actions and notices. These messages stay easy to inspect in browser dev tools.

| Direction | Example |
| --- | --- |
| Browser → server | `{"type":"placeCell","x":7,"y":4}` |
| Browser → server | `{"type":"placeCells","indices":[391,392,393]}` |
| Browser → server | `{"type":"placePattern","name":"Glider"}` |
| Browser → server | `{"type":"clearGrid"}` |
| Browser → server | `{"type":"resync"}` |
| Server → browser | `{"type":"welcome","color":7862008,"width":96,"height":54}` |
| Server → browser | `{"type":"presence","players":2}` |
| Server → placing browser only | `{"type":"placed","name":"Block","indices":[0,1,96,97]}` |
| Server → browser | `{"type":"error","message":"Invalid action"}` |

### Delta synchronization

Every binary frame starts with a nine-byte header. A one-byte kind precedes two big-endian unsigned 32-bit integers, the update sequence and generation. A generation is one simulation step. The sequence also advances for each edit that changes the board, so two edits between ticks have distinct sequence numbers.

| Kind | Payload | Client behavior |
| --- | --- | --- |
| 1 · Snapshot | 5 bytes per live cell, a 16-bit index and RGB | Replace the board and set the sequence. |
| 2 · Delta | 6 bytes per changed cell, a 16-bit index and 32-bit packed state | Apply the next sequence in order. Zero clears a cell. The alive bit preserves live black cells. |

The server compares `6 × changes` with `5 × population` before encoding. A stable generation sends only the header. Repainting a cell in its existing color sends nothing. The client redraws the full grid on snapshots, resize and grid-line changes.

Clearing resets both simulation buffers and the active frontier. The server advances the sequence and publishes a nine-byte empty snapshot, which replaces the board on every client. Clearing an already empty grid has no effect.

### System flow and recovery

Both tabs start with a stable Block. Player A adds an isolated cell that dies on the next tick. To illustrate [how the client recovers](client/connection.ts), suppose tab B skips the first update.

```mermaid
sequenceDiagram
    accTitle: A shared edit and a private resync
    accDescr: Tab B misses update 41, detects the gap on update 42 and requests a snapshot. Tab A continues playing.
    participant A as Tab A
    participant S as Bun server
    participant B as Tab B
    Note over A,B: Both tabs have sequence 40 at generation 12
    A->>S: placeCell
    Note over S: Validate and paint the cell
    S-->>A: Delta 41 · Cell added
    S--xB: Delta 41 · Skipped
    Note over S: Tick to generation 13
    S-->>A: Delta 42 · Cell removed
    S-->>B: Delta 42 · Cell removed
    Note over B: Expected 41, received 42
    B->>S: resync
    Note over B: Pause input
    S-->>B: Private snapshot 42
    Note over B: Replace grid and resume input
```

Tab B keeps its connection and color. Its private snapshot uses the current sequence, so tab A can receive update 43 without a gap.

### Connection behavior

- Every connection gets a random hue with fixed saturation and lightness. Colors may repeat.
- Joining or reconnecting gets a private snapshot at the current sequence. Player counts travel separately. Neither changes the shared sequence.
- A sequence gap or invalid frame triggers one `resync` request. The browser ignores further deltas until a complete snapshot restores the grid.
- With `closeOnBackpressureLimit: true`, Bun disconnects a slow client when unsent updates reach the server’s [per-connection buffer limit](https://bun.com/reference/bun/WebSocketHandler). This frees server memory at the cost of a pause for that player. Their browser reconnects and resumes from a fresh snapshot.
- A closed socket or 4.5 seconds without a valid board frame triggers reconnection. Retries start after 250 ms and back off to 5 seconds. Each attempt has 8 seconds to obtain a snapshot. Offline edits are discarded.
- Input is limited to 4,096 bytes per message, 512 cells per batch and 30 messages per connection per generation. The server validates the entire batch before painting. It rejects malformed actions and closes the socket on oversized messages or excess traffic.

Deploy the server and browser bundle together. Reload older tabs after upgrading from the snapshot-only format. The 16-bit indices support up to 65,536 board positions.

## Check, test and build

```sh
bun run check
bun test
bun run bench
bun run build
```

The tests cover the Life rules, boundaries, color mixing, pattern motion, malformed messages, competing writes and recovery. They also compare cells, population and changed indices against the [original full scan](tests/full-scan.ts) over 800 seeded generations. The benchmarks use a fixed 96 × 54 board so local settings do not affect comparisons.

The build copies `config.json` into `dist/` alongside the server and browser assets. Run `bun index.js` from that directory. Edit `dist/config.json` to resize a built deployment without rebuilding. Each new build replaces this copy.

For browser tests, install Node.js 24 or newer for the Playwright CLI. The app itself runs on Bun.

```sh
bunx playwright install chromium firefox webkit
bun run e2e
```

The browser suite builds the app and starts a separate server on port 3179. It checks resized coordinates, controls, two-tab updates, a forced disconnect and recovery from a deliberately skipped delta in Chrome for Testing, Firefox and WebKit. On Linux, use `bunx playwright install --with-deps chromium firefox webkit` to include system libraries.

## Deploy

```sh
docker build -t lifegrid .
docker run --rm -p 127.0.0.1:3717:3717 lifegrid
```

The image includes the build’s grid settings. To override them at runtime, mount a JSON file read-only at `/app/config.json`.

`GET /health` returns HTTP 200 with `ok`. The [CI workflow](.github/workflows/ci.yml) runs on pushes and pull requests. It type-checks, tests the production bundle in browsers, builds the image and checks the container’s health endpoint and home page.

Run one replica. **Restarting the process clears the grid.** Multiple replicas would host separate worlds. To serve over HTTPS, terminate TLS at a reverse proxy and forward WebSocket upgrades on `/ws`. The client selects `wss` automatically.

## Performance and limits

For **A** queued cells and **N** total positions, the frontier takes O(A) work per active tick and O(1) when idle. The worst case and memory cost remain O(N). The two cell buffers use 41,472 bytes on the default board. The preallocated index queue and membership flags add 25,920 bytes.

The [engine](shared/game.ts) switches to a sequential scan for the next tick when it evaluates at least **2/3 of the board** and at least **1/8 of the board changes**. It checks both conditions after every tick.

Run `bun run bench` to compare the same fixtures on both traversals. These are ranges from three runs on a Ryzen 9 9950X3D with Bun 1.4.5 on Windows. Each run warms up for 1,000 iterations and measures 5,000 operations. The full scan evaluates 5,184 cells each time.

| Board | Cells evaluated by new engine | Full scan median | New median | New 99th percentile |
| --- | ---: | ---: | ---: | ---: |
| Settled blocks | 0 | 56.9–57.1 µs | Below timer resolution | 0.2 µs |
| 1 Blinker | 21 | 53.1–55.0 µs | 0.4 µs | 0.7–0.8 µs |
| 60 Blinkers | 1,230 | 55.6–56.7 µs | 18.7–18.9 µs | 20.1–20.5 µs |
| 312 Blinkers | 5,184 | 57.0–57.8 µs | 56.3–56.6 µs | 61.5–63.8 µs |

### Why 2/3 and 1/8?

**Coverage** tells us how much work the frontier can skip. In a separate three-run comparison, I disabled the automatic switch and placed Blinkers five cells apart, filling rows from `(2, 2)`. At 165 Blinkers (66.8% coverage), the frontier still saved 2–3 µs per tick. At 172 (69.7%), both paths took about 55 µs. At 180 (72.9%), the full scan won. The 2/3 cutoff switches slightly early on this machine.

**Changes** predict the cost of rebuilding the queue. An isolated Blinker away from the edges changes 4 cells and queues 21 each tick. At two-thirds coverage, the expected share of changed cells is `(2/3) × (4/21) ≈ 12.7%`, close to 1/8. A full scan always covers 100% of the board, so the change threshold lets the engine switch back to the frontier when activity drops.

### Network cost

For a delta, encoding and repainting cost O(changed cells). The server writes into a reusable buffer. Each browser maintains a 20,736-byte cell array at the default size. One edit on the benchmark board takes **15 bytes instead of 6,729** for a full snapshot.

The same benchmark compares encoding paths with 1,344 live cells in stable blocks.

| Operation | Median | 99th percentile | Payload |
| --- | ---: | ---: | ---: |
| Scan and encode JSON | 30.7–32.0 µs | 440.7–524.4 µs | 21,216 B |
| Scan and encode a full snapshot | 2.8 µs | 2.8–3.0 µs | 6,729 B |
| Encode a stable tick | 0.1 µs | 0.2 µs | 9 B |
| Encode one changed cell | 0.1 µs | 0.3 µs | 15 B |
| Encode 96 changed cells | 0.3 µs | 0.3 µs | 585 B |

Encoding times use a prepared set of changes and exclude simulation, WebSocket framing, network transit and drawing. Sub-microsecond values are near the timer resolution. Payload sizes are exact for these fixtures.

Each player still receives every shared update. For much larger sparse boards, split the world into active regions and subscribe players to the regions they can see. Persistent worlds and separate rooms are outside this take-home.

## What I’d do with more time

**Color blending.** Compare the specified sRGB channel averaging with perceptual blending in Oklab, evaluating visual quality against the additional CPU cost per birth.

## AI usage

I used OpenAI Codex (GPT-6) and its PDF skill to review the brief and plan the application. I chose Bun for its built-in WebSocket support and a custom simulation engine with Canvas rendering. I asked Codex to keep the TypeScript concise so I could explain the code in a walkthrough.

I delegated the implementation, artwork, automated tests, CI, Docker setup and documentation to Codex. During playtesting, I found that a single cell often died before I could place its neighbors, so I asked Codex to add drag-to-draw.

### Key prompts (paraphrased)

- Use Bun for the server.
- Use composition in TypeScript and avoid OOP.
- Keep the code clean and minimize boilerplate.
- Add click-and-drag drawing.
- Let players drag patterns onto the grid while keeping random placement.
- Evaluate MessagePack and optimize for a performance-sensitive client.
- Send cell deltas and recover automatically if a client misses an update.
- Use an active frontier to skip cells whose neighborhoods have stayed the same.
- Separate the browser, server and shared code so a new contributor can find each entry point.
- Add a button and server action to clear the shared grid.
- Configure the grid dimensions in a JSON file.
- Playtest the frontend as a new player and improve usability on desktop and touch screens.

## Other work

I built [Revolut Emergency](https://github.com/Annihil/revolut-emergency), an unofficial Electron desktop app for Revolut. It let people freeze their cards, review transactions and contact support even if they’d lost their phone.

The app quickly gained a following. When Revolut raised concerns about customer safety, I agreed with their assessment and shut down the project at their request.

---

[Geist](docs/geist-license.txt) is bundled under the SIL Open Font License 1.1.
