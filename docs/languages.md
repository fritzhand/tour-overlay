# A tour in more than one language

There is no language switch inside the library yet. A tour in two languages is two tours
that share their step ids and their `data-tour` names. This is the layout that worked.

## One source file per page and language

```
tours/
  projects.en.source.json   →  projects.en.json  +  projects.en.voice.json
  projects.es.source.json   →  projects.es.json  +  projects.es.voice.json
public/tours/
  en/projects/*.mp3
  es/projects/*.mp3
```

- **Same step ids and spots in every language.** Only `title`, `text`, `lede`, `note`,
  chapter titles and `end` change. The spots point at the same elements, so one
  `tour-overlay check --src` covers both.
- **Each language has its own voice.** Put it in that source's `voice`. The voice is part
  of every step's hash, so the two languages never share a take by mistake.
- **Each tour and language gets its own voice folder.** The voice command stops rather
  than overwrite a file its manifest did not make, but separate folders mean the question
  never comes up, and a step id can repeat across tours.
- **`pronounce` is per language.** A product name may need a different spelling for each
  voice.

## The words on the buttons

Every label the overlay draws is in `TourStrings`. Pass the ones for the language through
`strings`. Here is a full Spanish set to start from:

```ts
import type { TourStrings } from "tour-overlay";

export const ES: Partial<TourStrings> = {
  launchTitle: "Haz el recorrido",
  start: "Empezar el recorrido",
  startAt: (t) => `Empezar: ${t}`,
  notNow: "Ahora no",
  about: (d) => `unos ${d}`,
  fine: "Las palabras aparecen en pantalla mientras se dicen. Presiona Esc para salir cuando quieras.",
  fineNoVoice: "Presiona Esc para salir cuando quieras.",
  chaptersLabel: "Empezar desde una parte",
  endTitle: "Ese es el recorrido",
  endText: "",
  done: "Listo",
  again: "Ver de nuevo",
  close: "Cerrar el recorrido",
  prev: "Paso anterior",
  next: "Siguiente paso",
  finish: "Terminar el recorrido",
  play: "Reproducir",
  pause: "Pausar",
  mute: "Silenciar la voz",
  unmute: "Activar la voz",
  blocked: "Presiona reproducir para escuchar la voz.",
  stepOf: (c, n, of) => `${c} · ${n} de ${of}`,
  region: "Recorrido guiado",
  chapters: "Partes",
  newTab: "(se abre en otra pestaña)",
};
```

One string is not in `TourStrings`: the length shown next to each chapter ("30 seconds",
"2 minutes") comes from `duration()` in English. `about` wraps it, so the Spanish launcher
reads "unos 30 seconds". Until that is translatable, you can leave the chapter lengths as
they are or hide them with `.to-chapter .to-dim, .to-actions > .to-dim { display: none; }`.

## Picking the language at run time

Import every language's script and pick one when the tour is created. Make the language a
dependency of the effect, so switching it rebuilds the tour:

```tsx
const TOURS = {
  en: { script: projectsEn, manifest: projectsEnVoice, strings: {} },
  es: { script: projectsEs, manifest: projectsEsVoice, strings: ES },
};

useEffect(() => {
  const { script, manifest, strings } = TOURS[lang];
  const t = createTour({ script, manifest, strings, audioBase: `/tours/${lang}/projects/` });
  tour.current = t;
  return () => t.destroy();
}, [lang]);
```

Keep the same `storageKey` for every language: someone who saw the tour in English does
not need it offered again in Spanish.

## Voices that run at different speeds

Two voices reading the same idea can differ a lot in pace, and a translation is often
longer than the original. Listen to both before you ship. `voice.speed` in the source is
passed to your voice command as `{speed}`; make sure your command uses it (see
[custom voices](./custom-voices.md)). A change of speed changes every hash, so the next
`tour-overlay voice` records every line of that language again.
