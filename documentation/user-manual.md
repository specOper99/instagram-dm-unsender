# User manual

The script is expected to run on the page that contain the relevant messages; where you usually type in your messages.

## Prerequisites

1. Install a userscript manager
2. [Install the userscript](#installing)
3. Go to your messages and select a chat 
4. There a menu with a "Start" button should appear

## Install a userscript manager

> Don't know what a userscript is? Check out the following introduction: https://github.com/OpenUserJs/OpenUserJS.org/wiki/Userscript-beginners-HOWTO

Install a Userscript manager for your browser :

- [Firefox](https://addons.mozilla.org/en-US/firefox/addon/violentmonkey/)
- [Chrome](https://chrome.google.com/webstore/detail/violentmonkey/jinjaccalgkegednnccohejagnlnfdag?hl=en)

## Install the userscript 

[Install latest stable release](https://github.com/thoughtsunificator/instagram-dm-unsender/releases/latest/download/idmu.user.js)

[Install development (master) version](https://github.com/thoughtsunificator/instagram-dm-unsender/raw/userscript/idmu.user.js)

[Older releases](https://github.com/thoughtsunificator/instagram-dm-unsender/releases)

## Use the menu

| Control | What it does |
|---|---|
| Messages | Unsends your messages. |
| Reactions | Removes your reactions from their messages. Can run together with Messages. |
| Hide their messages | Hides the other person's messages on your screen. Nothing changes for them. |
| Filters | Narrows a run. See [below](#choose-what-gets-unsent). |
| Speed | The gap between clicks. A slower speed is less likely to be refused. |
| Ping when done | Plays a short tone when the run ends. |
| Start, Pause, Resume | Runs, holds, and continues from the same place. See [Using the chat yourself](#using-the-chat-yourself). |
| Skip | Leaves the message or reaction that is being handled and moves on. |
| Stop | Ends the run and gives the page back at once. A message that was already confirmed can still go. |

The status line counts what happened:

- **skipped**: you pressed Skip.
- **refused**: Instagram did not accept it. After 6 in a row the run stops. Wait a while before starting again.
- **missed**: the menu or the reaction did not open after 3 tries.
- **kept**: a filter protected it.
- **not yours**: the reaction belongs to someone else.

### Using the chat yourself

While a run is working, the page is covered and the keyboard is blocked, so that a stray click cannot land in the middle of an unsend. You get the page back when the run is paused, stopped, or finished:

- **Pause** finishes the current step first, usually within a second. When the status line says "Paused. You can use the chat.", you can scroll, type, and unsend messages by hand.
- **Resume** covers the page again and goes back to where the run was. Messages you sent during the pause are kept. If an "Unsend?" window is open, close it first.
- **Stop** ends the run. **Start** begins a new one.

Opening another chat stops the run, also while it is paused.

During a run, lines that Instagram adds by itself, such as "Audio call ended", "Ada took a screenshot", or an emoji pong score, are hidden on your screen, because they can stop the chat from scrolling. They come back when the run ends. If the chat still jumps back, the status line says that older messages were not reached.

## Choose what gets unsent

Open **Filters** in the menu. With no filter on, a run unsends every message you sent in the chat. When several are on, a message has to pass all of them.

| Filter | What it does |
|---|---|
| Dates | Ready-made ranges, such as the last 7 days or older than a year. They fill in the two dates below. |
| From, To | First and last day to touch, both included. Leave one empty for no limit on that side. Use the same day twice for a single day. |
| Only with | Unsends only messages with one of these words. Separate them with commas. |
| Never with | Keeps every message with one of these words. |
| Type | Everything, text only, or media only (photos, videos, voice messages, shared posts). |
| Keep newest | Leaves this many of your newest messages. |
| Stop after | Stops once this many messages are unsent. |

- Reactions follow the dates only.
- A message whose date or type can't be read is kept.
- Filters stay on until you clear them, and they can't be changed during a run.
- Dates come from the separators Instagram shows between messages. A conversation that runs past midnight under one separator counts as the day it started.
