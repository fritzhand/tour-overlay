/* A made-up script for the tests. */
export const script = {
  voice: { engine: "test", voice: "v1", speed: 1 },
  chapters: [
    { id: "welcome", title: "Welcome", audience: "visitor" },
    { id: "basics", title: "Basics", audience: "member" },
    { id: "billing", title: "Billing", audience: "member" },
    { id: "help", title: "Help" },
  ],
  steps: [
    { id: "w1", chapter: "welcome", page: "/", title: "Hello", text: "This is the welcome page.", say: "This is the welcome page.", hash: "h-w1" },
    { id: "b1", chapter: "basics", page: "/app", spot: "nav", title: "Navigation", text: "The menu.", say: "The menu.", hash: "h-b1" },
    { id: "b2", chapter: "basics", page: "/app", spot: ["search", "menu"], title: "Search", text: "Find anything.", say: "Find anything.", hash: "h-b2" },
    { id: "p1", chapter: "billing", page: "/settings?tab=billing", title: "Plans", text: "Your plan.", say: "Your plan.", hash: "h-p1" },
    { id: "h1", chapter: "help", title: "Help", text: "Ask us.", say: "Ask us.", hash: "h-h1" },
  ],
};
export const manifest = { takes: { b1: { hash: "h-b1", seconds: 4.2 }, b2: { hash: "OLD", seconds: 3 } } };
