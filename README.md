# the-switcher

Two dialogs for [Obsidian](https://obsidian.md) that take you where you want to be, without leaving the keyboard.

- **Go to file** finds a file by its name, an alias, or its folder.
- **Find in files** finds a text in your notes, or what a regular expression matches, and shows the note around it. It also replaces what it finds, in one line or in all your notes, with groups and case changes as in Vim.

In both, you pick a result and open it in the current tab or in a new one. Paths you never want to see are hidden with regular expressions, and each dialog remembers its own.

There are no settings. Everything the plugin does is on this page.

## Requirements

- Obsidian 1.8.7 or later
- The desktop app or the mobile app. What differs in the mobile app is under [On a phone or a tablet](#on-a-phone-or-a-tablet).

## Installation

the-switcher is in the community plugin directory of Obsidian.

1. In Obsidian, go to **Settings → Community plugins**. If community plugins are still turned off, turn them on.
2. Select **Browse** and search for **the-switcher**.
3. Select **Install**, and then **Enable**.

Obsidian tells you when there is a newer version, and installs it for you.

### By hand

1. Download `main.js`, `manifest.json`, and `styles.css` from the [latest release](https://github.com/somebodil/the-switcher/releases/latest).
2. In your vault, create the folder `.obsidian/plugins/the-switcher/` and put the three files in it. `.obsidian` is a hidden folder.
3. Restart Obsidian.
4. Go to **Settings → Community plugins** and switch on **the-switcher** in the list of installed plugins.

To update, replace the three files with the ones from a newer release and restart Obsidian.

## Getting started

The plugin adds three commands:

- **the-switcher: Go to file**
- **the-switcher: Find in files**
- **the-switcher: Replace in files**, which opens Find in files ready to replace

None has a hotkey until you give it one under **Settings → Hotkeys**. Until then, run them from the command palette.

## Go to file

The dialog lists the files of your vault, of every type. The file you are looking at is left out, because you are already there.

### What to type

Words are separated by spaces, and a file has to match all of them. Upper and lower case are the same, and spaces inside names do not count: `alphabeta` finds `Alpha Beta`.

| You type       | You get                                                            |
| -------------- | ------------------------------------------------------------------ |
| `alpha`        | Files with `alpha` in the name, in an alias, or in the folder path |
| `alpha beta`   | Files that match both words, in any order                          |
| `"alpha beta"` | Files that match the two words next to each other                  |
| `-alpha`       | Everything except what `alpha` matches                             |
| `Notes/`       | Files in a folder whose path has `Notes`                           |
| `Notes/alpha`  | Of those, the files with `alpha` in the name or in an alias        |
| `alpha.md`     | Files with `alpha.md` in the name, the extension included          |

- Every file is found by its extension too: `alpha.md` finds the note `Alpha`, and `png` lists the PNG images. Only files other than Markdown notes show it.
- A result shows the full path of the file, with the name of the file standing out. A path that is too long for the row is cut in its middle, and the name always stays: `Projects/2026…/Notes/Alpha`. What the query matches in the folders is marked too, in a softer colour than a match in the name.
- When a word matches an alias, that alias is shown under the name.
- A word is also looked up as a whole in the folder path. `Notes/alpha` therefore lists everything in a folder `Notes/Alpha` as well.

### Order of the results

1. Names and aliases that start with more of the words come first.
2. Then files where a word is found in nothing but the extension go after the others.
3. Then alphabetically. A file is listed under an alias when the first word matches that alias and not the name.
4. Then Markdown notes before other files.
5. Then recently opened files.
6. Then recently modified files.

Emoji are skipped in steps 1 and 3, so `📝 Memo` starts with `memo` and is listed under M.

## Find in files

Type a text, and the dialog lists every line of your Markdown notes that has it, with the name of the note and the number of the line.

- The text is taken as you type it, spaces included, unless the regular expression switch is on.
- Upper and lower case are the same, unless the match case switch is on.
- A line is listed once, however often it has the text.

Under the results, the dialog shows the note around the selected line, with the text highlighted. This preview follows the selection as you move through the results.

Opening a result opens the note at that line, with the text selected.

The results are ordered by note, alphabetically by the name of the note, and within a note from the top line down.

The notes are read when the dialog opens: all of them the first time, and after that only the ones that changed. In a large vault the first time takes a moment, and the dialog says `Reading the notes...` until it is done. A note that cannot be read is passed over, and the console tells why. A note that is open in an editor is searched as the editor has it, with what you typed and is not saved yet.

A search does not hold up your typing. In a large vault it looks at the notes a few at a time, and lists the first lines while it is still looking at the rest. The number of matching lines comes last: it reads `50 / ...` until every note was looked at. A keystroke that changes the text starts the search over.

### Match case and regular expressions

Two switches at the right end of the query change how it is taken. A click turns one on or off, and so does its key, which its tooltip tells.

| Switch             | Key     | When it is on                                  |
| ------------------ | ------- | ---------------------------------------------- |
| Match case         | `Alt+C` | Only the text with the case you typed is found |
| Regular expression | `Alt+R` | The query is a JavaScript regular expression   |

The switches stay as you left them until Obsidian closes. Find in files and Replace in files share them.

### Regular expressions

With the regular expression switch on, the query is a [JavaScript regular expression](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Regular_expressions). That is close to a search of Vim with `\v`: `(`, `)`, `|`, `+`, `?` and `{` have their meaning without a backslash.

- **Line by line.** Each line is matched by itself. `^` and `$` are the start and the end of a line, and a match does not go on into the next line. As in Vim, the line break at the end of a note ends its last line, and no empty line follows it.
- **Unicode.** `.` is one character, also for an emoji, and `\p{L}` is a letter of any script.
- **A backslash too many does no harm.** A backslash before a character that means nothing in a pattern, as in `\#` or `\-`, stands for that character.
- **A pattern in the making.** While the query is not a valid regular expression, such as `(\w+`, it turns red and the dialog says what is wrong with it.
- **Matches of nothing.** A pattern such as `^` or `\b` matches no text, and the lines where it matches are listed.

| Query                | Finds                                       |
| -------------------- | ------------------------------------------- |
| `colou?r`            | `color` and `colour`                        |
| `\bTODO\b`           | `TODO` as a word, and not in `TODOS`        |
| `^\s*- \[ \]`        | Tasks that are not done                     |
| `\[\[([^\]\|]+)`     | Links, with the name of the note in a group |
| `^$`                 | Empty lines                                 |
| `\p{Script=Hangul}+` | Korean words                                |

#### A pattern that takes too long

Some patterns try a vast number of ways to match a line before they give up, and a match cannot be stopped once it started. `(\w+\s?)+$` can take half a minute on a sentence that ends with a full stop. So a regular expression is first tried on the notes in the background, and the dialog looks only at the notes where it was quick. When a note takes more than a second, the dialog says that the regular expression takes too long, and in which note, while Obsidian goes on as before. Change the query, and the search starts again.

What makes a pattern slow is mostly a repeat inside a repeat, as in `(\w+\s?)+`. With one repeat, as in `[\w\s]+$`, it is quick.

## Replace in files

**Replace in files** is Find in files with one more input under the query: the text to put in place of the text that is found. In the dialog, `Mod+R` switches between finding and replacing, and keeps what you typed.

While you replace, each result shows its line as it will be: the text that is found is struck out on red, and the replacement follows it on green. The preview shows the note in the same way.

- **One line.** `Alt+Enter` or **Replace** replaces the text in the selected line, every time the line has it. The selection goes on to the next line, so you can go through the results one by one: look at the preview, and replace the line or move on.
- **All notes.** `Mod+Alt+Enter` or **Replace all** replaces the text in every note that has it, also in the lines that are not listed. First the dialog asks, and says how many places in how many notes will change. `Enter` replaces, and `Esc` goes back.
- **Undo.** After a replacement, a notice says what changed, and its **Undo** button puts the notes back. A note that was changed again since then is left as it is. The notice stays for 10 seconds.

What is replaced is what the search finds, as the switches say. With the regular expression switch off, the replacement goes in exactly as you typed it. An empty replacement removes the text. Notes that the exclude input hides are not changed.

- In the replacement input, `Enter` replaces in the selected line as well. In the query, it opens the selected line.
- A note is changed from the text it has at that moment. When a line is no longer what the dialog read, nothing is replaced in it, and the results show the note as it is now.
- What you typed in an open note and is not saved yet is saved first, so it is replaced as well.
- A note that was deleted or renamed since the dialog read it, or that cannot be written, is left as it is, and a notice names it.
- A note that starts with a byte order mark, as Notepad on Windows can write, keeps it at the start.
- Obsidian takes a moment to write each note. While it writes many, the numbers at the right of the exclude input count them, as in `Replacing: 640 of 2000 notes`. Before Replace all asks, they say `Counting...` while many matches are counted, and `Enter` does nothing until the question is there.

### Replacing with a regular expression

With the regular expression switch on, the replacement can bring in what each match has, as in a `:s` command of Vim or in JavaScript:

| In the replacement          | Puts in                                                        |
| --------------------------- | -------------------------------------------------------------- |
| `\1` to `\9`, `$1` to `$99` | A group of the match                                           |
| `$<name>`                   | A named group, `(?<name>...)` in the query                     |
| `&`, `\0`, `$&`, `$0`       | The whole match                                                |
| `\n`, `\r`, `\r\n`          | A line break, of the kind that the note has: `\r\n` or `\n`    |
| `\t`                        | A tab                                                          |
| `\u`, `\l`                  | The next character in upper or lower case                      |
| `\U`, `\L`                  | What follows in upper or lower case, until `\E` or `\e`        |
| `\&`, `\$`, `\\`            | The character itself, as a backslash does before any other one |
| `$$`                        | `$`                                                            |

The query `(\w+)@(\w+)\.com` with the replacement `\U\2\E: \1` makes `anna@example.com` into `EXAMPLE: anna`.

- A group that the query does not have puts in nothing after a backslash. After `$`, as in `$5` or `$<name>`, it stays as you typed it.
- `$12` is group 12 when the query has twelve groups, and otherwise group 1 followed by `2`.
- A line break that the replacement puts in shows as `↵` in the results.
- A note that changed after the search, as by a sync, is left as it is, and a notice names it: on a new line the regular expression could take too long. The results then show the note as it is now.
- With the switch off, the replacement is taken as you type it: `&` is `&`, and `\1` is `\1`.

## Keys

Both dialogs have the same keys. `Mod` is `Ctrl` on Windows and Linux, and `Cmd` on macOS. `Alt` is `Option` on macOS.

| Key         | What it does             |
| ----------- | ------------------------ |
| `↑` `↓`     | Move through the results |
| `Enter`     | Open in the current tab  |
| `Mod+Enter` | Open in a new tab        |
| `Mod+E`     | Go to the exclude input  |
| `Mod+S`     | Go back to the query     |
| `Esc`       | Close the dialog         |

Find in files has five more:

| Key             | What it does                                  |
| --------------- | --------------------------------------------- |
| `Mod+R`         | Switch between finding and replacing          |
| `Alt+C`         | Turn match case on or off                     |
| `Alt+R`         | Turn regular expressions on or off            |
| `Alt+Enter`     | Replace in the selected line, while replacing |
| `Mod+Alt+Enter` | Replace in all notes, while replacing         |

- A click opens a result in the current tab, and `Mod+click` in a new tab.
- `Home` and `End` move the cursor in the input you are typing in. They do not jump through the results.
- A file that already has a tab does not get a second one. Opening it in a new tab takes you to the tab that is there.
- Up to 50 results are listed. The numbers at the right of the exclude input, such as `50 / 371`, tell how many are listed and how many there are.

## Hiding paths

The input under the query is the exclude input. It takes JavaScript regular expressions, separated by commas. A file is hidden when one of them matches its path, counted from the root of the vault. Upper and lower case are the same.

| Exclude input       | What is hidden                                 |
| ------------------- | ---------------------------------------------- |
| `^Archive/`         | Everything in the top-level folder `Archive`   |
| `(^\|/)_templates/` | Every folder called `_templates`, however deep |
| `^Archive/, \.png$` | The folder `Archive`, and every PNG image      |
| `daily, weekly`     | Every path with `daily` or `weekly` in it      |

- **It stays.** What you type is saved and is there the next time, also after Obsidian restarts. Empty the input to see everything again.
- **Each dialog has its own.** Hiding a path in one dialog does not hide it in the other. Replace in files is Find in files, and has its exclude input.
- **A pattern in the making does no harm.** While a pattern is not a valid regular expression, the input turns red and that pattern is left out. The other patterns still apply. `*.png` is such a pattern: a regular expression cannot start with `*`, so write `\.png$`.
- **A pattern that takes too long does no harm either.** The patterns are first tried in the background. One that takes more than a second on the paths, as `^(\w+\s?)+$` can on a long name, is left out like one that is not valid: the input turns red, and its tooltip tells why. Until it is known which paths are hidden, nothing is replaced. [What makes a pattern slow](#a-pattern-that-takes-too-long) is the same as in a search.
- **A comma can be part of a pattern.** It is not a separator when it is escaped (`\,`), inside square brackets (`[a,b]`), or inside a quantifier (`{1,3}`).

The two exclude inputs are kept as `fileExclude` and `textExclude` in the `data.json` of the plugin. When that file is changed from outside Obsidian, by a sync or by hand, the dialogs use the new values the next time they open.

## Size

You change the size of a dialog with the mouse.

- **Width.** Drag the left or the right side. A dialog stays in the middle of the window, so both sides move.
- **Height.** Drag the lower side. A lower corner changes the width and the height at once.
- **Results and preview.** In **Find in files**, drag the line between the results and the preview up or down to give one of them more room.
- **Back to the start.** Double-click what you dragged, and it is as it was before you changed it.

Each dialog remembers its own size. The sizes are kept on the device and not in `data.json`, so a sync does not carry them to a screen they do not fit.

## On a phone or a tablet

In the mobile app the three commands are in the command palette and in the ribbon menu, each with its icon, and you can put them on the mobile toolbar. A tap on a result opens it in the current tab.

- **A dialog is as large as the app makes it.** On a phone it is as wide as the screen and goes down to the keyboard. Its sides are not dragged.
- **On a phone, Find in files has no preview.** There is no room for it, and no key that moves the selection, so there are the results only: the line, the note, and the number of the line.
- **On a phone, the exclude input is above the query,** next to the keyboard, in versions of Obsidian that have the query under the results. The replacement is under the query.
- **On a phone, Replace replaces in the first result.** No key moves the selection there. After a line is replaced the next one is first, so another tap replaces that one.
- **On a tablet, Find in files has its preview.** You drag the line between the results and the preview with a finger. With a keyboard the keys work as on a computer.
- **On a tablet, a dialog ends above the keyboard of the screen.** When the keyboard leaves it too little room where it is, it goes up to the upper side of the screen.

## Development

You need [Node.js](https://nodejs.org) 24 or later.

```bash
npm install
npm run dev     # rebuilds main.js on every change
npm run check   # type check, lint, and tests
npm run build   # type check, then the main.js of a release
```

- `src/search` holds the searches. They know nothing about Obsidian, so their tests run with plain Node.js.
- `src/ui` holds the dialogs.
- `src/note-texts.ts` reads the notes for Find in files, and changes them when text is replaced.
- `src/regex-guard.ts` has `src/regex-worker.ts` try a regular expression on the notes in a worker, before a search looks at them. `src/exclude-guard.ts` does the same for the exclude input and the paths. A plugin has one file of code, so `esbuild.config.mjs` builds the worker by itself and puts its code into `main.js` as a text.
- `src/main.ts` adds the commands and saves the exclude inputs.
- `e2e/` runs a build inside Obsidian, on a vault that it makes, and checks what the dialogs do through the debugging port of the app. `e2e/page.mjs` is what the two tests share.
    - The desktop app: `node e2e/desktop.mjs <work folder> <folder with the three files> <Obsidian program>`.
    - The Android app, on an emulator or a device that `adb` works with: `node e2e/mobile.mjs <work folder> <folder with the three files>`.

To try a build, copy `main.js`, `manifest.json`, and `styles.css` to `.obsidian/plugins/the-switcher/` in a vault.

A release is built by GitHub Actions when a tag with the version of `manifest.json` is pushed. The message of the tag becomes the notes of the release. The files of a release come with an [artifact attestation](https://docs.github.com/en/actions/security-for-github-actions/using-artifact-attestations/using-artifact-attestations-to-establish-provenance-for-builds), a signed statement that they were built from this repository:

```bash
gh attestation verify main.js --repo somebodil/the-switcher
```

## Acknowledgements

- Inspired by Go to File, Find in Files, and Replace in Files in [IntelliJ IDEA](https://www.jetbrains.com/idea/).
- Some ideas for the query of Go to file come from [Another Quick Switcher](https://github.com/tadashi-aikawa/obsidian-another-quick-switcher) by Tadashi Aikawa. the-switcher shares no code with it.

## License

[MIT](LICENSE)
