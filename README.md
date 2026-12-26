![The hero fighting through a torchlit dungeon full of patched-in trampolines](https://raw.githubusercontent.com/VedSoni-dev/patch-notes/main/public/shots/cover.jpg)

# PATCH NOTES

Die. Write one new rule. Play the game you just changed.

A dungeon crawler for one to four players, in the browser. Every time you die, you write one new rule in plain English. An AI writes the code for it, a bot tests it, and it becomes part of your game. Then the boss patches you back.

Play it: https://patch-notes-publik.vercel.app

## How it works

- The game runs in a sandboxed iframe with no network access and no way to reach the page.
- A rule goes to the server, where a model edits the game's own TypeScript and writes tests for the change.
- The page runs the new build in throwaway sandboxes: the rule's own tests, a minute of bot play, clearing a room, and beating the boss. A failed build gets two repairs. After that you keep the game you had.
- Your patches are saved in your browser.
- In co-op the host runs the game and friends join by link. Everyone can write patches, and all of them run on the host's AI.

[ARCHITECTURE.md](ARCHITECTURE.md) has the details.

## Run it yourself

Needs Node 26.

```sh
npm install
PUBLIK_API_KEY=... npm run dev
```

Without a key you can still play, and connect your own AI from the title screen.

## License

MIT
