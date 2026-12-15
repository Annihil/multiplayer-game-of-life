# Lifegrid

A multiplayer Conway’s Game of Life. Open two tabs to the same server and paint on a shared grid. When three neighbors bring a cell to life, their colors mix.

![Lifegrid’s shared grid and four pattern buttons](docs/lifegrid.png)

## Run locally

Use Bun 1.4.5, the version pinned in CI and Docker.

```sh
bun install --frozen-lockfile
bun start
```

Open **http://127.0.0.1:3717**. Use `bun run dev` during development for hot reload. The server reads `HOST` and `PORT` at startup. To play across devices on a trusted network, set `HOST=0.0.0.0` and open the host machine’s LAN address.

## Try it in two tabs

1. Choose **Block**. Both tabs should show the same four live cells and the same generation. The block stays still.
2. In the second tab, click a cell to recolor it, or drag to paint a line. Try three adjacent cells in a straight line to make a Blinker. You can also focus the board, move with the arrow keys and press Space or Enter.
3. Drag a **Glider** or **Spaceship** from the toolbar onto the grid. Only you see the preview. Release to place it in your color, or cancel with Escape or by releasing outside the grid. Click or tap any pattern for a random spot.
4. Close one tab and watch the player count change. Reopen it to see the current world.

The board starts empty and advances once per second, even while you draw. A lone cell dies on the next tick. The grid and full-screen controls affect only your view.

## Follow one click through the code

| Step | What happens |
| --- | --- |
| [Input](src/client.ts) | Convert the pointer position to grid coordinates. Send one `placeCell` action or a batch of cell indices during a drag. |
| [Server](src/server.ts) | Validate the action and apply the connection’s color. Process edits and ticks in arrival order. The last edit to a cell wins. |
| [World](src/game.ts) | Write a packed integer at `y * width + x`. The low 24 bits hold RGB. Bit 24 distinguishes a live black cell from an empty one. |
| [Broadcast](src/server.ts) | Write the live cells into one reusable buffer and publish its used bytes to everyone, including the sender. |
| [Display](src/render.ts) | Read each cell directly from the binary frame and draw it on a device-pixel-scaled Canvas. Only the server runs the simulation. |

Patterns use [short rows of text](src/patterns.ts). A drag centers the shape on the pointer and shifts it inward near the edges so it fits. The client sends the previewed cells in one `placeCells` action on release. A click sends `placePattern` and the server picks a random position. Only `#` cells overwrite the board.

The first click after idle goes out immediately. For the next 50 ms, a set collects unique cells for one batched send. To fill gaps in a fast stroke, the client takes one step per cell along the longer axis and rounds the other coordinate.

### How a generation works

`tick` reads the current buffer and writes every result into a second buffer. Swapping the buffers after the entire pass makes each change simultaneous. Cells outside the finite 96 × 54 grid count as dead.

- Two live neighbors preserve the current state.
- Three keep a live cell’s color or revive a dead cell using the three neighbors’ average. Each RGB channel is rounded independently. Red, green and blue produce `#555555`.
- All other counts leave the cell dead. The neighbor scan can stop at four.

The engine uses plain data and functions. It has no networking, rendering or timing dependencies. To change the dimensions, adjust the defaults in `createWorld` and keep room for the largest pattern (5 × 4).

### Network contract

One Bun process serves the page, `GET /health` and WebSockets at `/ws`. Bun’s built-in pub/sub fits one shared world and avoids an extra runtime dependency. The [protocol](src/protocol.ts) uses JSON text frames for actions and notices. These messages stay easy to inspect in browser dev tools.

| Direction | Example |
| --- | --- |
| Browser → server | `{"type":"placeCell","x":7,"y":4}` |
| Browser → server | `{"type":"placeCells","indices":[391,392,393]}` |
| Browser → server | `{"type":"placePattern","name":"Glider"}` |
| Server → browser | `{"type":"welcome","color":7862008,"width":96,"height":54}` |
| Server → browser | `{"type":"error","message":"Invalid action"}` |

Each binary frame is a complete snapshot. The first eight bytes hold the generation and online count as two big-endian unsigned 32-bit integers. Each live cell then takes five bytes, a big-endian unsigned 16-bit index followed by red, green and blue. Population is `(byteLength - 8) / 5`. This limits the board to 65,536 positions. Reload older clients when upgrading from the JSON-only protocol.

- Every connection gets a random hue with fixed saturation and lightness. Colors may repeat.
- The server publishes after edits, ticks, joins and departures. Clients can replace their entire view in one step, including after missed updates.
- A closed connection or 4.5 seconds of silence after a message disables input. Reconnection starts after 250 ms and backs off to 5 seconds. Each attempt has 8 seconds to receive a message. A new snapshot re-enables input. Offline edits are discarded.
- Input is limited to 4,096 bytes per message, 512 cells per batch and 30 messages per connection per generation. The server validates the entire batch before painting. It rejects malformed actions and closes the socket on oversized messages or excess traffic.

## Check, test and build

```sh
bun run check
bun test
bun run bench
bun run build
```

The tests cover the Life rules, boundary cells, color mixing, pattern motion, malformed messages, competing writes and recovery. The build bundles the server, client, font and page into `dist/`. To run that bundle, change into `dist/` and run `bun server.js` from there.

For browser tests, install Node.js 24 or newer for the Playwright CLI. The app itself runs on Bun.

```sh
bunx playwright install chromium firefox webkit
bun run e2e
```

The browser suite builds the app and starts a separate server on port 3179. It checks resized coordinates, controls, two-tab updates and a forced disconnect in Chrome for Testing, Firefox and WebKit. On Linux, use `bunx playwright install --with-deps chromium firefox webkit` to include system libraries.

## Deploy

```sh
docker build -t lifegrid .
docker run --rm -p 127.0.0.1:3717:3717 lifegrid
```

`GET /health` returns HTTP 200 with `ok`. The [CI workflow](.github/workflows/ci.yml) runs on pushes and pull requests. It type-checks, tests the production bundle in browsers, builds the image and checks the container’s health endpoint and home page.

Run one replica. **Restarting the process clears the grid.** Multiple replicas would host separate worlds. To serve over HTTPS, terminate TLS at a reverse proxy and forward WebSocket upgrades on `/ws`. The client selects `wss` automatically.

## Performance and limits

A full pass costs O(width × height) time and space. The two cell buffers use 41,472 bytes at the default size. A dense scan keeps the code short and the cost predictable for this board.

The server used to allocate an array for each live cell before serializing the list to JSON. The binary encoder scans the same board and writes directly into a reusable buffer. The client reads the frame with a `DataView`. This saves **68% of the snapshot bytes** on the benchmark board and removes the temporary per-cell arrays on both ends.

Run `bun run bench` to compare both paths. Here are the ranges from three runs on a Ryzen 9 9950X3D with Bun 1.4.5 on Windows, using 1,344 live cells in stable blocks. Each run warms up for 1,000 iterations and measures 5,000 individual operations.

| Operation | Median | 99th percentile | Payload |
| --- | ---: | ---: | ---: |
| Scan and encode JSON | 30.5–30.6 µs | 484–514 µs | 21,216 B |
| Scan and encode binary | 2.7–2.8 µs | 2.8–2.9 µs | 6,728 B |
| Advance one generation | 54.4–55.1 µs | 58.1–60.2 µs | — |

These are local microbenchmarks. They exclude WebSocket framing, network transit and drawing. A separate Chrome loopback check of 50 isolated clicks measured a median of 63.1 ms from pointer down to processing the next snapshot before the change and 1.1 ms afterwards. Most of that improvement came from removing the initial batching delay. The browser measurement ends before display presentation.

Full snapshots simplify recovery, but each edit sends another copy to every player. For more players, measure outbound traffic first, batch edits and send changed cells between periodic snapshots. For much larger sparse boards, track active regions. Persistent worlds and separate rooms are outside this take-home.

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

## Other work

I built [Revolut Emergency](https://github.com/Annihil/revolut-emergency), an unofficial Electron desktop app for Revolut. It let people freeze their cards, review transactions and contact support even if they’d lost their phone.

The app quickly gained a following. When Revolut raised concerns about customer safety, I agreed with their assessment and shut down the project at their request.

---

[Geist](docs/geist-license.txt) is bundled under the SIL Open Font License 1.1.
