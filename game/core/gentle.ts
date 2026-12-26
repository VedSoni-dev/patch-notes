// Calm mode. The page turns it on and off, even mid-fight. Everything that shakes, flashes or glows passes through
// a few places (the camera, the box batch, particles, arcs, numbers), and those are the ones that check it.
// Effects added by patches use the same places, so they calm down too.
export const gentle = { on: false };
