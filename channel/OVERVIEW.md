Channel is a TV guide of your workspaces. Open it from the Channel row at the top of the sidebar.

The large screen shows the app a workspace is running, rotating through every workspace whose app is live every 15 seconds. Pause it, step through channels, or open the real app in your browser. The guide strip below lists every workspace with a smaller preview; workspaces with nothing running show "no signal".

Previews are screenshots, refreshed every few seconds, not interactive pages. They come from amp-core's local stacks: the plugin reads each worktree's `.env` for the stack's address and seeded admin login, signs in with a headless copy of Chrome on this machine, and keeps one page per stack open while the Channel screen is open. Nothing leaves your machine. It needs Chrome, Chromium, Edge or Brave installed.

Beside the guide is the channel agent, a background Claude agent you can ask about progress or design choices across every workspace. Each question carries a summary of every workspace, and the agent reads their agents' timelines with Paseo's own tools. It is told not to change anything unless you ask. Its id is kept in `~/.paseo-channel/`.
