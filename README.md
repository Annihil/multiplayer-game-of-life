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
3. Add a **Blinker** to see an oscillator, or try **Glider** and **Spaceship** to watch patterns travel. Each button drops its shape at a random position in your color. Overlaps and edges can change what happens next.
4. Close one tab and watch the player count change. Reopen it to see the current world.

The board starts empty and advances once per second, even while you draw. A lone cell dies on the next tick. The grid and full-screen controls affect only your view.

## Follow one click through the code

| Step | What happens |
| --- | --- |
| [Input](src/client.ts) | Convert the pointer position to grid coordinates. Send one `placeCell` action or a batch of cell indices during a drag. |
| [Server](src/server.ts) | Validate the action and apply the connection’s color. Process edits and ticks in arrival order. The last edit to a cell wins. |
| [World](src/game.ts) | Write a packed integer at `y * width + x`. The low 24 bits hold RGB. Bit 24 distinguishes a live black cell from an empty one. |
| [Broadcast](src/server.ts) | Serialize all live cells once, then call `server.publish` on the world topic. The sender receives the same snapshot as everyone else. |
| [Display](src/render.ts) | Draw the snapshot on a device-pixel-scaled Canvas. Only the server runs the simulation. |

Patterns use [short rows of text](src/patterns.ts) for both the previews and the server’s placement logic. Only `#` cells overwrite the board. The random origin keeps the full shape in bounds.

For fast strokes, the client fills in gaps between pointer positions by taking one step per cell along the longer axis and rounding the other coordinate. A set collects unique cells for 50 ms at a time, so a long drag can cross many cells without sending a message for each one.

### How a generation works

`tick` reads the current buffer and writes every result into a second buffer. Swapping the buffers after the entire pass makes each change simultaneous. Cells outside the finite 96 × 54 grid count as dead.

- Two live neighbors preserve the current state.
- Three keep a live cell’s color or revive a dead cell using the three neighbors’ average. Each RGB channel is rounded independently. Red, green and blue produce `#555555`.
- All other counts leave the cell dead. The neighbor scan can stop at four.

The engine uses plain data and functions. It has no networking, rendering or timing dependencies. To change the dimensions, adjust the defaults in `createWorld` and keep room for the largest pattern (5 × 4).

### Network contract

One Bun process serves the page, `GET /health` and WebSockets at `/ws`. Bun’s built-in pub/sub fits one shared world and avoids an extra runtime dependency. The browser uses the standard WebSocket API. The [protocol](src/protocol.ts) is JSON.

| Direction | Example |
| --- | --- |
| Browser → server | `{"type":"placeCell","x":7,"y":4}` |
| Browser → server | `{"type":"placeCells","indices":[391,392,393]}` |
| Browser → server | `{"type":"placePattern","name":"Glider"}` |
| Server → browser | `{"type":"welcome","color":7862008,"width":96,"height":54}` |
| Server → browser | `{"type":"snapshot","generation":8,"players":2,"cells":[[391,7862008]]}` |
| Server → browser | `{"type":"error","message":"Invalid action"}` |

- Every connection gets a random hue with fixed saturation and lightness. Colors may repeat. Each snapshot contains `[index, rgb]` pairs, one per live cell. Population is the array length.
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

On a Ryzen 9 9950X3D running Bun 1.4.5 on Windows, [the benchmark](tests/bench.ts) averaged **0.059 ms per tick** over 1,000 ticks after warmup with 1,344 live cells in stable blocks. One JSON snapshot was **21,216 bytes** before framing. The timing covers simulation only.

Full snapshots simplify recovery, but each edit sends another copy to every player. For more players, measure outbound traffic first, batch edits and send changed cells between periodic snapshots. For much larger sparse boards, track active regions. Persistent worlds and separate rooms are outside this take-home.

## AI usage

I used OpenAI Codex (GPT-6) and its PDF skill to review the brief and plan the application. I chose Bun for its built-in WebSocket support and a custom simulation engine with Canvas rendering. I asked Codex to keep the TypeScript concise so I could explain the code in a walkthrough.

I delegated the implementation, artwork, automated tests, CI, Docker setup and documentation to Codex. During playtesting, I found that a single cell often died before I could place its neighbors, so I asked Codex to add drag-to-draw.

### Key prompts (paraphrased)

- Use Bun for the server.
- Use composition in TypeScript and avoid OOP.
- Keep the code clean and minimize boilerplate.
- Add click-and-drag drawing.

## Other work

**Before submission, add links to personal projects** and a short note about your contribution to each.

---

[Geist](docs/geist-license.txt) is bundled under the SIL Open Font License 1.1.
