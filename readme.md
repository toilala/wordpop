# WordPop

A fast, no-nonsense dictionary for people who read a lot and want definitions without the hassle of tabs. No AI, no tracking,no nonsense definitions only .

Most dictionary extensions are bloated, slow and just don't fit my needs. I had a hard time finding an extension that was a simple, instant popup without any hassle.I built it as a convinience tool for myself.

- Uses DictionaryAPI for words and Wikipedia for entities (like "New York City").

- Saves lookups in your browser cache. Next time you see the word, it loads in **0ms**.

- No accounts.No logins

## Load it

The extension is the `src` folder, nothing to build.

- Chrome: go to `chrome://extensions`, turn on Developer mode, click Load unpacked and pick the `src` folder.
- Firefox: go to `about:debugging#/runtime/this-firefox`, click Load Temporary Add-on and pick `src/manifest.json`.
