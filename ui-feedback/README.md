# ui-feedback

Select part of any page in Chrome and say what's wrong. Pick the repo, model, and
reasoning level, and a new Paseo worktree workspace starts with an agent working
on the fix. The agent gets the screenshot and page context.

```
extension (select + comment + screenshot)
  → native messaging host (started by Chrome on demand, extension-ID locked)
    → Paseo daemon (address read from ~/.paseo/config.json)
      → worktree workspace (branch-off) + agent with prompt and images
```

There is no server to run and no token to paste.

## Setup (once)

Requirements: Paseo running on the same machine, and Chrome (or Edge, Arc, Brave,
Vivaldi, Chromium) on macOS or Linux.

```sh
git clone git@github.com:ocnc/paseo-plugins.git && cd paseo-plugins/ui-feedback
./install.sh
```

Then open `chrome://extensions`, turn on Developer mode, choose **Load unpacked**,
and select `extension/`.

`install.sh` only writes one small JSON file per browser. The file says "extension
`plllcfcpcpoabghdffpjdkaiacelfdam` may start `host/run.sh`". The ID is fixed by the
manifest `key`, so it's the same for everyone. There's no Node or npm step: the host
runs on Paseo's bundled runtime and uses Paseo's own client library, so it always
matches your daemon's version. Without Paseo.app (Linux or a standalone daemon), it
falls back to system `node` and `npm install`s the client. Re-run `install.sh` if
you move the folder.

**Updating:** `git pull`, then click ↻ on the extension in `chrome://extensions`.

## Use

Click the toolbar icon or press **Alt+Shift+F**. Drag to select an area, or click to
select a single element. Type or dictate what's wrong, pick the project, model, reasoning
level and mode, then press **↵** (**⇧↵** adds a new line). Your last choices are remembered
per site. The permission mode defaults to your Paseo default (e.g. Auto mode).

**Voice:** press **⌘D** (or the mic button) to dictate and **⌘D** again to insert the
text. It uses Paseo's own dictation model, the same as ⌘D in the app. Pressing ↵
while recording transcribes and sends; Esc discards the recording. The first time,
a tab opens asking for microphone access; that one grant covers every site.

Each report creates a branch `ui-feedback/<slug>-<rand>` off the repo's default
branch. Screenshots and metadata are also saved under `~/.paseo-ui-feedback/shots/`.

## Troubleshooting

- Host errors are logged to `~/.paseo-ui-feedback/host.log`.
- "Native host not installed": run `./install.sh`.
- The host finds the daemon from `daemon.listen` in `~/.paseo/config.json` (default
  `127.0.0.1:6767`). Overrides: `PASEO_DAEMON_URL`, `PASEO_HOME`, `PASEO_APP`,
  `UI_FEEDBACK_SHOTS`, `UI_FEEDBACK_BRANCH_PREFIX`, `UI_FEEDBACK_KEEP_DAYS`.
- Not supported yet: daemons with a password, daemons on another machine (unless you
  set `PASEO_DAEMON_URL`), and Windows.

## Privacy

The prompt includes the page URL, visible text near your selection, and screenshots.
On pages showing real personal or customer data, all of that goes into the agent's
context.
