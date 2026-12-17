/* Wires the tour into the example. The same few lines work in any site. */
import { createTour } from "/dist/tour-overlay.min.js";

const script = await (await fetch("/tour.json")).json();

const tour = createTour({
  script,
  // No voice files in this example: every step runs at reading pace.
  manifest: null,
  storageKey: "acme-tour",
  onEvent: (e) => console.debug("[tour]", e),
});

// First visit: offer the tour once. Closing it, or finishing it, means it is not offered again.
if (location.pathname === "/") setTimeout(() => tour.offer("basics"), 600);

window.tour = tour; // for poking at it in the console
