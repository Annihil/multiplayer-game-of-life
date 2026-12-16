import { createWorld, liveCells, tick } from "../../shared/game";
import { patterns, placePattern, type Pattern } from "../../shared/patterns";

const behavior = { Block: "Stays still", Blinker: "Flips each tick", Glider: "Moves diagonally", Spaceship: "Moves left" };

// Precompute one cycle locally. CSS plays the frames only while the button is in use.
function preview(name: Pattern) {
  const icon = document.createElement("span");
  icon.className = "preview";
  const size = { Block: 10, Blinker: 7, Glider: 6, Spaceship: 4 }[name];
  const centerX = patterns[name][0].length % 2 ? 5 : 5.5;
  const centerY = patterns[name].length % 2 ? 5 : 5.5;
  const world = createWorld(11, 11);
  placePattern(world, name, 0, () => 0.5);
  for (let step = 0; step < 4; step++) {
    const frame = document.createElement("span");
    for (const [index] of liveCells(world)) {
      const pixel = document.createElement("i");
      const x = index % world.width - centerX;
      const y = Math.floor(index / world.width) - centerY;
      pixel.style.width = pixel.style.height = size + "px";
      pixel.style.transform = `translate(${x * (size + 2)}px, ${y * (size + 2)}px)`;
      frame.append(pixel);
    }
    icon.append(frame);
    tick(world);
  }
  return icon;
}

export function patternButton(name: Pattern) {
  const button = document.createElement("button");
  const label = document.createElement("span");
  const caption = document.createElement("small");
  caption.textContent = behavior[name];
  label.append(name, caption);
  button.append(preview(name), label);
  button.setAttribute("aria-label", name);
  button.setAttribute("aria-description", behavior[name]);
  button.title = `Drag ${name} onto the grid or click for a random spot`;
  return button;
}
