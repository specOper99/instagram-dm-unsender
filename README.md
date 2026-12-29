# instagram-dm-unsender (idmu)

> Project is under heavy refactoring (see PR 88), bear with us while everything gets bettered.

Userscript that allows you to mass unsend all your DMs on Instagram. 

In sum, it is a privacy tool that aim to empower Instagram users by giving them more control over their data.

> ⚠️ While unsending prevents the other party from reading your messages it does not always necessarily mean Instagram has deleted your data so make sure to ALSO send a data removal request according to the laws of the country you live in.

## Why

As of 2023 [instagram.com](https://www.instagram.com) would not allow its users to batch unsend their messages which is why this project came to be.

The userscript allows a user to batch unsend DMs in a thread on the web version of [instagram.com](https://www.instagram.com) 

## Features

- **Unsend your messages** in a chat, one after the other, from the newest to the oldest.
- **Remove your reactions** from the other person's messages, on its own or in the same run.
- **Choose what goes** with filters: a date range (or a preset such as the last 7 days), words to look for, words to protect, text or media only, how many of the newest to keep, and how many to unsend before stopping.
- **Hide their messages** while you work, so only yours stay on screen.
- **Pause, resume, skip, or stop** at any point, and set the speed. While paused or stopped, the chat is yours to use, and Resume goes back to where the run was.
- **Get past the lines Instagram adds**, such as "Audio call ended", "Ada took a screenshot", or an emoji pong score. They can stop a chat from scrolling, so they are hidden during a run and come back afterwards.
- **Stay light in long chats.** Only the messages on or near the screen are looked at.
- **Back off** when Instagram refuses, and stop after several refusals in a row.

Every option is explained in the [user manual].

> ⚠️ Unsending cannot be undone. The first time, set **Stop after** to a small number and try it on a chat that does not matter.

## What's new in 1.1.0

- Calls, screenshots, and similar lines no longer end a run before the top of the chat.
- If older messages can't be reached, the status line says so instead of "Done".
- A message that is a single emoji is unsent like any other, and is not mistaken for a reaction. Tapping one can start Instagram's emoji pong game.
- Pause and Stop unlock the page. Before, it stayed covered while a run was paused.

## State of Affairs

⚠️ Not all languages are supported as of yet so **please set your UI language to English before running the script**. If you do want your language supported you are always welcome to make a [contribution](./.github/CONTRIBUTING.md).

## Use cases

Individuals seeking to transition to something like Fediverse and want to "remove" their messages from Meta's database.

> If you see a useful use cases that's not here then by all means feel free to edit this file to add it

## What's the difference between deleting and unsending?

Deleting a thread will only delete messages on your end but the other party will still be able to read your messages.

On the other hand, unsending of a thread will result in the deletion of messages on both ends, rendering the other party unable to read your messages.

## How does it work 

This script is meant to be run on the page that lists the message threads.  

⚠️ **The UI will only appear once you select a message thread**

1. Open a chat, choose **Messages**, **Reactions**, or both in the menu, and press **Start**.
2. The script handles what is on screen, scrolls up, and loads older messages as it goes.
3. It ends at the oldest message, at the start of your date range, or at your limit. The status line says which, and how many messages were unsent, kept, refused, or missed.

While a run is working, the page is covered and the keyboard is blocked, so that a stray click cannot land in the middle of an unsend. Press **Pause** or **Stop** to use the chat yourself.

Keep the tab in front during a run, because browsers slow down background tabs. Opening another chat stops the run, also while it is paused.

![UI Preview](preview.gif)

> This was recorded with an older version, so the menu looks different now. This showcases a very simple case where two users are logged to instagram using two distinct browser windows, the user on the right side is the one that's unsending its messages, as you can see, they are removed as well for the user on the left side.

Click [here](./src/ui/default/README.md) to read about the default unsend strategy/workflow.

⚠️ Instagram has rate limits. After a certain number of messages, you might get temporarily blocked from unsending another message for a period of time. You can confirm this by manually unsending a message, if it fails then you might have been temporarily blocked.

> Still not working? Read the [bug report](#-bug-report) section.

# How can I use it?

Read the [user manual].

To run the code in this repository, build it and add `dist/idmu.user.js` to your userscript manager:

```sh
npm ci
npm run build
```

> The install links in the user manual, and the update address inside the script, belong to the [original project](https://github.com/thoughtsunificator/instagram-dm-unsender). Its version can differ from this one, so turn off automatic updates for the script if you built it from here.

## Development

Read the [developer manual].

## 🧒 Contributions

Contributions [are more than welcome](./.github/CONTRIBUTING.md).

## 👾 Bug report 

❗The issue will not be considered unless you provide ALL the required information as per the template. If you're going to do a bug report then do it right.

To report a bug please use [this link](https://github.com/thoughtsunificator/instagram-dm-unsender/issues/new?template=bug_report.md) while following the template.

## 💡 Feature request 

❗Make sure your suggestion is not already on the [TODO.md](TODO.md) and hasn't [already been requested](https://github.com/thoughtsunificator/instagram-dm-unsender/labels/enhancement).

To suggest an idea please use [this link](https://github.com/thoughtsunificator/instagram-dm-unsender/issues/new?template=feature_request.md).

[testing documentation]: ./test/README.md
[user manual]: ./documentation/user-manual.md
[developer manual]: ./documentation/developer-manual.md
