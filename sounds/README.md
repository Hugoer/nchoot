# Sounds

Put MP3 files here with these exact names. Any file that's missing just stays silent, so you
can add them one at a time. Everyone can mute with the speaker button in the top bar (each
device remembers its own setting).

| File | When it plays | Where | Plays |
| --- | --- | --- | --- |
| `lobby.mp3` | While players join | Host | Loop |
| `join.mp3` | Each time a player joins | Host | Once |
| `countdown.mp3` | 5-4-3-2-1 after the host clicks "Start game" (5 seconds) | Everyone | Once |
| `question.mp3` | While a question is open | Host | Loop |
| `tick.mp3` | Each of the last 5 seconds of a question | Host | Once per second |
| `timeup.mp3` | The timer reaches zero | Host | Once |
| `reveal.mp3` | The correct answer is shown | Host | Once |
| `correct.mp3` | Your answer was right | Players | Once |
| `wrong.mp3` | Your answer was wrong, or you didn't answer | Players | Once |
| `final.mp3` | The final podium | Everyone | Once |

Tips: keep effects short (under ~100 KB) and loops under ~1 MB, cut so they repeat seamlessly.
This repo is public, so only add sounds you're allowed to publish (e.g. CC0 sounds).
