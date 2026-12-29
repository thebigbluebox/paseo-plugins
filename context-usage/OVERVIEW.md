# Context usage

Shows which agent chats are using the most of their context window, so you can spot the chats that will cost the most tokens on their next message.

## How it works

The plugin reads the agent list from the selected host every 30 seconds, and again each time you open the list. Each agent reports the tokens in its context window and the window's size after a turn. Chats that have not reported yet show a dash and sort last. Archived and background agents are left out.

## What it adds

- A Context row at the top of the sidebar. It shows how many chats are at 70% of their context window or more. Pressing it lists the top 15 chats by context used, with the chat title, its workspace, a bar, and the token count. Tapping a chat opens it.
- A Context usage screen with the full list.
- A badge on each sidebar workspace row with the highest context use among its chats, such as "71% ctx". It appears only at 50% or more. It is amber from 50% and red from 80%. You can hide it from the sidebar's Show menu.

## Data and limits

The plugin only reads agent data from your own Paseo host through the Paseo SDK. It sends nothing elsewhere and has no settings. Context figures are as fresh as the agent's last turn. It needs Paseo 0.22.0 or later.
