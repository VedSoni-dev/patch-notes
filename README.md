![Someone types "every enemy is now a chicken" and the whole dungeon turns into giant chickens](https://raw.githubusercontent.com/VedSoni-dev/patch-notes/main/docs/hero.webp)

# PATCH NOTES

**Die. Write one new rule. Play the game you just changed.**

You die. You type "every enemy is now a chicken". An AI writes the code, a bot tests it, and you walk back into a dungeon full of giant chickens. Then the boss reads your patch and writes one back.

Play it in your browser, alone or with up to three friends: https://patch-notes-publik.vercel.app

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
