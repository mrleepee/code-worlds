# Code worlds

A walkable 3D city drawn from a codebase. One building is one module.
What it is for, what works today and what comes next are in [VISION.md](VISION.md).

    python3 extract.py projects/code_worlds
    python3 serve.py

That builds the example, a small city drawn from this repository's own Python and JavaScript. Reading JavaScript takes a parser, which
[uv](https://docs.astral.sh/uv) fetches the first time.

Open http://localhost:8767/ for the first city, or add `?city=<project>` for another.

The start screen opens on your first visit to a city, and after that you go straight in. On your very first visit, the first steps in the top left corner
show what to do and tick themselves off. They are listed in `steps.js`. Show the first steps in the Menu brings them back.

At the top are what you use all the time: search, Ask Claude, the map, the carpet and the people who are here. Everything else is in the Menu beside them:
the other cities, plans, pull requests, the timeline, What if, stopping a service, the guided stories, the settings and Help.
Beside a building, a strip at the bottom has what you can do there. A new control goes in the strip if it is about where you are standing,
in the Menu if you use it now and then, and at the top only if you need it all the time. `menu.css` has the looks of both.

Press N, or Dusk in the Menu, for evening light with lit windows and wet streets. `&light=dusk` opens a city that way. The circuit shines by its own light, so it has neither.
The Menu has a Faster setting for slower machines, which leaves out reflections, soft shading in corners and glow.
It is never chosen for you: if the first few seconds are slow, the Menu suggests it. The light is all in `light.js`.

Press F, or the Fly button, for a flying carpet, or a hoverboard on the circuit board. Steer with W, A, S and D, hold Shift to go faster, and use Space and X to go up and down. It climbs over the roofs by itself.
Hold Space and it goes up to 600 metres, ever faster, so the whole city fits below you. The view tilts towards its middle, or straight down if you face away. From up there it also flies faster.
Click the ground or the map and it takes you there. F again lands, at the door if you are over a building. Claude flies beside you on jets. `flight.js` decides how it flies and `ride.js` draws it.

Press H, or Names in the sky in the Menu, to project the name of every borough, district and square into the sky, each on a beam from its own ground. They hang lower when you are low. They keep a readable size
however far off they are, and where two would overlap, the larger or the nearer one shows. `areas.js` says which names there are and where, and `sky.js` draws them. In the temple they name its courts.

Everyone has a job. Ask any of them what they are responsible for, how it works, whom they work with directly and what breaks
without them, then pick a colleague and you are taken there. `jobs.js` puts the other answers together from the code: imports,
and which function calls which. A call that can't be read from the code for certain is left out, so a missing caller doesn't prove there is none.

Everyone begins with what they do or are responsible for. Code Worlds always writes that line itself, from the code. A comment or docstring in the code helps to understand it, but nobody ever reads one out.
Building a city ends with this: `extract.py` has your own Claude Code write the lines that are missing, and only for people who are new or whose code has changed, then records them. Under each line the page says that Claude wrote it from the code.
Somebody whose line isn't written yet says what the code shows by itself, such as what they are given and give back, and the page says that too. If Claude Code isn't there, or your limit is reached, the city is built all the same and the next build goes on from there.
`--no-lines` and `--no-voices` leave these steps out. The first build of a large city writes a line for everyone, a few thousand people in an hour or so.

Every city has an elder, who lives in a crooked old house near the entrance, sits on its porch and remembers how the code came to be. Walk up, or press Hear the elder in the Menu, and listen to one chapter or the whole story. You can pause, and go back to the chapter before.
How do you know? under a chapter shows the merges and commits it rests on, and the words in them that say why. Where nobody wrote down why, the elder says so. A large area with a history mostly of its own has its own elder: with fewer than 150 units there is one, and never more than four.
`elder.py` has your own Claude Code write the story from the history of the branch in git. It sends what was written about each merge, in git and in its pull request if `gh` is signed in, when it was, how many files of which area it touched, and the plans and decisions that were added in the merges that mattered most. It sends no code, and leaves out addresses and what looks like a key. Names of people and customers are neither told nor shown. Claude lists those it finds, and you can add more in `data/<city>/unspoken.json`, as a list of words.
Then Claude reads each chapter again beside what was written in its merges, and the program checks that those commits exist, that dates and numbers are in them, and that a reason is there word for word. A chapter that can't pass is left out.
`extract.py` runs it after a build and `serve.py` while it is running, but a story less than a week old is left alone. For a history of 800 merges and commits with two elders it takes about ten minutes, and a fair part of a five-hour limit. `--no-lines` leaves it out too. By hand:

    python3 elder.py <city> --count       how many elders there would be
    python3 elder.py <city>               tell the story again now

`recite.py` records the elders with [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M), which is slower than what everyone else uses but is only needed once a week, and makes the voice old: lower, slower and croaky. `uv run recite.py --samples <folder>` lets you hear each of the six voices. A copy of the repository without its full history gives an elder who came later and doesn't remember the beginning.

When you open a pull request, `serve.py` has lines written for the people whose code is new or different there, 300 at most each time you open it. They appear while you look round. Once it is merged, the next build uses the same lines.

`introduce.py` does the writing, and can be run by itself:

    python3 introduce.py <city> --count       how many have no line yet
    python3 introduce.py <city> --try 40      a few from all over the city, printed so you can judge them

It sends the code to Claude Code, which gets no tools and checks each line against the code in a second question. Files that your Claude Code settings or the repository's deny, and the usual files for secrets, are not sent.
The lines are kept in `data/<city>/introductions.json`. `--model` picks the model (Haiku if left out).

Claude walks beside you. Press Q, or Ask Claude while you talk to someone, and type a question about that person, building or district.
`serve.py` passes it to the [Claude Code](https://claude.com/claude-code) installed on your computer, so it runs on your own account, and the page never sees your sign-in.
If you are signed in, an `ANTHROPIC_API_KEY` set in your terminal is left out, so questions are never charged to it. It is kept if you aren't signed in, if `ANTHROPIC_BASE_URL` is set, or if you use Claude through Bedrock, Vertex or Foundry.
Claude Code works in the city's repository with only the tools that read files. It skips the usual files for secrets, and any that your
Claude Code settings already deny. Its hooks and other settings are left out. The code it reads goes to Claude, as in any Claude Code session, and the conversation is kept in your Claude Code history.
It needs Claude Code 2.1.248 or later. If several are installed, the first on your `PATH` that is new enough is used. `--model` picks the model. Cities built before `serve.py` existed need `extract.py` run again. `companion.js` draws Claude, as Clawd if you have that model at `clawd/assets/Clawd.glb` (git ignores the folder, so it isn't published), and `asking.js` says what is sent.

People can speak. `uv run speak.py <city>` records them with [KittenTTS 2 Pico](https://huggingface.co/KittenML/kitten-tts-2-pico) on your own machine, into
`data/<city>/voices`. It needs ffmpeg and node, and fetches the model (about 30 MB) and what it needs to run (over 1 GB) the first time. Recorded are the stories, the levers,
and every answer of everyone you can meet, in the city and in the pull requests and plans you have opened. That can be thousands of lines, so the first time takes some minutes. What Claude says is only shown.
What you hear first is recorded first. When you open a pull request or a plan, `serve.py` has everything recorded that people say there and not in the city itself, and someone whose line is just being made starts to speak when it is ready.
`extract.py` runs it after each build, and it records only what has changed. It also replaces recordings that were made an older way, and each stays in use until its new one is ready. `voices.js` says who speaks which line, and `looks.js` which voice they have. V, Mute beside what someone says, or Voices off in the Menu, turns the voices off.

Talk to anyone and the view comes in on their face. `faces.js` draws skin, eyes and hair; `looks.js` says who looks like what.
The bodies are mixed from [MakeHuman](https://github.com/makehumancommunity/makehuman)'s base mesh and shapes, which are CC0.
Their clothes are cut from those bodies, so they fit everyone, and `looks.js` says who wears what.
To rebuild them, run `blender/human.py`, `blender/tailor.py`, then `blender/people.py`; each file starts with its command.
`blender/elder.py` makes the elders from the same bodies: it models every wrinkle, sits them down, and lets their cloaks fall with Blender's cloth. `elders.js` seats them, and `homes.js` builds a house for each on free ground nearby, board by board. On the circuit board an elder is a robot like those on television around 1960, in a shed of scrap. Where there is no room for a home, and in the temple, an elder sits outside.
A donkey stands at the queue, if the project has one. Each roll of paper in its baskets is a job that waits. It grazes when nothing does, and hangs its head when the queue is stopped. It isn't in the temple, where no work moves, and on the circuit board a robot with racks does its work. `donkey.js` is how both behave.
It was made by [Quaternius](https://quaternius.com/packs/ultimateanimatedanimals.html) and is CC0. `blender/donkey.py` rounds it off and adds the baskets.
The letters are [Ubuntu](https://design.ubuntu.com/font), served from `assets/fonts` under the Ubuntu Font Licence.

## Adding a codebase

Make a folder anywhere with a `city.json`, then run `extract.py` on it. Three lines are enough for a city with
districts, buildings, people at the doors, search and connections:

    {"title": "My service", "repo": "~/code/my-service", "root": "src/my_service"}

Everything else adds to that. `extract.py` stops and lists what is wrong if a line points at code that isn't there.

| In `city.json` | What it does |
|---|---|
| `repo`, `root`, `tests` | The repository (absolute, `~` or relative to the project folder), and the package and tests inside it |
| `package` | The name the code imports itself by. Defaults to the root folder's name. `""` if it imports from the root directly |
| `language` | `python` (the default), `rust` or `javascript`, or a list: `["python", "javascript"]` |
| `labels`, `split` | District names, and how to divide a big package by `words` in file names or by `folders` |
| `districts` | Districts you choose yourself: `id`, `label` and `files`, each a path, a `folder/` or a pattern such as `*.js` for the files in one folder. These are taken out before `split` |
| `boroughs` | The main parts or technologies, each made of districts and landmarks. One for each package if left out. See below |
| `sounds` | How a name is said when it isn't said as written: `{"nginx": "engine X"}`. Only the recorded voices use it |
| `bands` | Districts and squares from south to north. Worked out from size in the first build if left out |
| `landmarks` | The services: `id`, `kind`, `of`, and optionally `keeper`, `talk`, `with`, `uses`, `at`, `in`, `title`, `map`, `records`, `service` with `file` |
| `ships` | Up to four services outside the system |
| `people` | Characters who stand at a module, with `talk` and `with` |
| `traffic` | What the simulation needs to know: who plays which role, what each step needs, what happens when it's missing. `crew` gives the `worker` and `visitor` their `name`, `of`, `talk` and `with` |
| `guards` | Text that must stay absent from the code, or from one file (`in`), for what is written here to be true |

A borough has an `id`, a `name`, what it is made `of`, a line `about` it, a `color`, a `wall` colour, a `roof` (`hip`, `gable`, `flat` or `saw`),
and lists of `districts` and `landmarks`. `uses` names the libraries it stands for, and `extract.py` checks that they are imported there.
Its leader is the keeper of the landmark named in `heart`, or someone described in `lead`. Every district belongs to one borough, and those
on the same side of the avenue must be next to each other.

`with` lists the people someone works with: `[[who, why, code], ...]`. `who` is a character, a module or a borough, and `code` may be `null`.
In a landmark, `uses` names the libraries its keeper looks after, so modules that import them are listed as colleagues.

`jobs.json` (optional) helps with a module that has no comment at its top. Its keeper says this until their line is written, and Claude gets it with the code: `{"module.py": ["Keeping ...", "module.py::function"]}`.

Kinds of landmark: `entrance`, `login`, `api`, `queue`, `scheduler`, `database`, `service`. Their models and usual places are
in `kinds.json`. Two of the same kind need different `at` values, measured from the middle of their square.

`places.json` is written by `extract.py` and says where everything stands, so buildings stay in place from one build to the next. Share it with the
project folder and everyone gets the same city. A building keeps its door where it is; once it fills its plot, it only grows taller.
Sizes are on a log scale: each doubling of a file's lines, from 16 to 4,096, makes it one equal step wider and taller, and a new plot has room for one step. A new module takes a plot that has come free,
or the end of a row. When a district needs another row, what is north of it moves as one, and `extract.py` says so. Delete the file to lay the city out afresh.

`levers.json` (optional) says what stops working when each service is stopped. `place` is a landmark, a module or `ship:<name>`.

`stories.json` (optional) is a list of guided routes. Each has a `button`, a `guide` and `stops`. A stop's `at` is `@<landmark>` or a module.

References to code are `file::function`, `file::Type::method` or `file#some text`.

In `traffic`, `roles` can name `front`, `login`, `store`, `queue`, `workers` and `clock`. Leave out what the system doesn't have.
Set `queueInMemory` when the queue is part of the program and is lost with it. An empty name in `tables` leaves that table out.
`where` notes the source of each number in `rules`. The page doesn't read it.

## Replaying a real run

A Python program can be recorded once and played back in its city: what ran when, whom it called, and how its records changed.

1. Record it. `record_python.py` marks the program's own functions as they are imported and writes down each call that took a millisecond or more, and each call to a web service, Neo4j, Redis, Bedrock or a file:

       python record_python.py --package PATH --out data/<project>/recording -- MODULE ARGS...

   The recording holds what was sent and stored, so use made-up input. `data/` is never committed.
2. Beside it, save `about.json` (`began` as a Unix time, `commit`, `on` as a date) and `records.jsonl`, one line per look at the records: `{"at", "kind": "records", "main": {...}, "around": [{"how", "props"}]}`.
3. In the project folder, write `recording.json`. It gives a name and a place for everything called, and says which fields to show in the parcel.
4. In `stories.json`, add `"recording": true` to the story and give each stop `seen`, the functions that mark its start (`module.py::Class.method`). Use `"tour": true` for a stop the recording can't show.

`extract.py` then checks the story against the recording. It stops if a stop names code that didn't run, leaves out or invents a call to an outside service, or gives the wrong progress. If the recording isn't on this machine, it says so and leaves the replay out.

## Changing the input

Press What if, in the Menu or at a building it was recorded for, to see the logic of one function as paths through a field north of the city. Every `if`, `elif`, `else`, loop, `try`, `match` and `return` is there, nested as it is in the code.
Pick another input, and the bright path shows the way the program then goes, with its gates open. Earth paths were taken by other inputs only, and overgrown ones by none.

A doorway stands where the function calls another one whose path the inputs change. Play goes in there, along the path inside, and comes out again where it left, so you follow the input from function to function and from file to file.
Going the same way through the same function a second time is left out. Where this input goes lists the functions on the journey, each under the one that calls it. When you pick another input, the list marks the function where the two first part, and a button takes you to that gate.

Play goes along the path and looks at each gate. Where a loop goes the way of an earlier round, it hurries past. Stop (P), Last gate (,) and Next gate (.) take you through it one decision at a time, from above or on foot. The bar says what each gate
asked, what the answer was, and in which file and line. Click a gate for its code, how many runs go each way, and an input that goes the other way. Any other function that ran can be picked too. The example has one:

    python3 record_paths.py projects/code_worlds

That runs the real program once for every combination of the inputs (at most 64), in a temporary copy of its code with made-up files, and writes `data/<project>/paths.json`.
A run can still reach whatever its code reaches, such as a web service or a database, so choose something that is safe to repeat. Only Python can be recorded: in a city that also has other languages, its Python part.

`paths.json` in the project folder describes it:

| In `paths.json` | What it does |
|---|---|
| `title`, `about` | What the panel says |
| `run`, `args` | The module to start, as in `python -m`, and what to pass it. `{files}` is the folder with the made-up files |
| `copy` | Which files of the root to copy, as patterns. `["**/*.py"]` if left out |
| `needs` | Libraries that must be there, so that a missing one isn't recorded as the program's own doing |
| `files` | The made-up files: a name, and its text, a list of lines, or JSON |
| `inputs` | Each has an `id`, a question to `ask`, and `choices` with an `id`, a `label` and any of `files`, `put`, `without` (names to leave out) and `args`. `"earlier": true` runs the program once before, and `since` holds the `files`, `put` and `without` that changed after that |
| `open` | The function to show first, where the journey starts: `"file.py::Class.method"` |
| `aside` | Small helpers that Play goes past and the list leaves out, if you like, written the same way |
| `put` | Text for the places marked `{{name}}` in the made-up files. A choice can have its own |
| `words` | Plain words to show with a condition or a result, if you like: `"file.py::Class.method#code": "what it means"`, with the code written as in the file. Add `@2` for the second place with the same code |

For more than one thing to follow, add `paths-<name>.json` files beside it. They are recorded together, and the page lets you choose between them by their titles.
A package that imports itself by its own name, or with `..`, is recorded too: the copy keeps the folder's name.

The recorder stops if `words` name something that is not in the code.
A `return` or an error that leaves through a `finally` skips the steps in it on the map. When a `with` swallows an error, the map stops there and says so.
Of one run, the first 40 calls of each function and 2,000 calls in all are kept. The page says what was left out. The page says so if the code has changed since the runs. What the recorder can't see is listed at the top of `record_paths.py`.

## Walking through a pull request

Open the Menu, press Pull requests and pick one. `compare.py` reads the code before and after it, and the page opens the city with both in it:

- **Buildings.** What stays the same is nearly white. A new building is green, a changed one has an amber frame, and one that is taken away stays standing in red, so you can see what used to be there. A blue kerb marks a building whose own code stays the same but which relies on something that changes.
- **Routes** between buildings. A new one is a solid line, a changed one has beads on it, and a removed one is dashed. A changed route still joins the same two buildings, but the calls on it, how they are made, or what is done at the other end is different.
- **People** answer "What does this change for you?". Someone whose code stays the same can name whom they call, and whom that one calls, down to the change.
- **Claude** gives a summary from what was measured. Read it and tell me more has Claude read the change itself, through your own Claude Code, and the page remembers the answer for that version.

Next stop takes you round, starting where the most others rely on a change. The panel lists everything, with the changed lines a click away, and also the files without a building, by why they have none: some aren't code, and some are code that the city can't read or was told to leave out.
Nothing here writes to GitHub or to your repository's files and branches. The city goes back to normal when you leave.

It needs GitHub's [gh](https://cli.github.com) command, signed in, and a city built since `compare.py` existed. Commits are fetched from `origin` if you don't have them yet. The code is only read, never run.
Without the page, or without GitHub:

    python3 compare.py projects/code_worlds 18
    python3 compare.py projects/code_worlds main my-branch
    python3 compare.py projects/code_worlds 603a7b0          what one merge did

It prints a link. The result is in `data/<project>/changes/`, with a full copy of the newer version for Claude to look in, so don't publish that either.
Files that your Claude Code settings keep private stay private there too, and so do the changes to them. The page can't open that copy.

If a version of a Python or JavaScript file can't be parsed, the city says so and claims nothing about it.

What it can't see: calls that can't be read from the code for certain, a call whose arguments change on another line than the name, and languages the city can't read, whose files are only listed. For Python and JavaScript, a change to comments, descriptions or layout alone is not counted as a change in behaviour; for Rust, only layout is told apart.
A pull request is shown on today's plots and with today's project folder. Lines in that folder that it would make untrue are listed. Stories, levers and traffic are left out.

## Planning a change

Open the Menu, press Plan a change and say what you need. Claude reads the code and works out what would have to change, which can take some minutes. Then the page opens the city with that plan in it. Nothing in the repository is changed.

- **Buildings.** One that would be new is see-through, and its size is a guess. One that would change has an amber frame, and one that would go has a broken red one. A blue kerb marks a building the plan doesn't touch but which relies on something that would change.
- **Routes** look as they do for a pull request: solid for new, beads for changed, dashes for removed.
- **People** answer "What would this change for you?", and still know their job as it is today. Those who are only planned say so.
- **Claude asks** what is for you to decide, and says what the plan takes for granted until then. Pick answers, or press Change the plan and say what should be different. After you ask Claude something, Put this in the plan takes the answer in.
- **Today** shows the buildings from above without the plan, until you press it again or walk on.
- **Specification** has Claude write the plan up for a developer or a coding agent, to copy or save as a file. The page says so if the text names files that are neither in the code nor in the plan.

Which files and functions to touch, and why, is Claude's idea. `plan.py` works out the rest from the code: whether they are there, which routes lead to them and who relies on them.
Where the two disagree the code wins, and the panel lists it under Doesn't agree with the code. A building that still uses something the plan takes away is listed there too. Have Claude settle this sends that list back.

Plans go through your own Claude Code, with only the tools that read files, as questions do. They are kept in `data/<project>/plans/`, with what you asked for and the specification. Opening an earlier one compares it with the code as it is then.
What it can't see is what a pull request can't see either. Nobody knows yet who would call a new function, beyond the routes Claude names.

## In the city together

Whoever opens the same city is in it with you. Each runs the city on their own computer, and sees the others walk or fly there with their Claudes beside them.

Open the city in a second window and you meet yourself, without an invitation. Keep both windows in view, because a browser stops drawing one that is covered. Your name comes from git until you change it under People.

**Finding people.** People, at the top, lists who is there and which building they are at. Press a name to go to them. From the air, everyone stands in a pillar of light in their own colour, with their name and how far off they are. When someone is out of view, their name waits at the edge of the screen on their side; click it to fly there. The map has everyone on it too. Be on my own, under You and this meeting, keeps you out of it all.

**Talking.** Press T, or Chat beside someone's name, or walk up to them and press E. There is a room for everyone and one for each pair of people. New room makes one for the people you pick, or one with a name that anyone in the city can join. What someone writes also shows above their head for a moment, and People counts what you haven't read. `chat.py` keeps the last 200 messages of each room in memory, until the meeting stops. It has rooms, members and numbered messages, as a Matrix server has, so one could take its place later.

**When nobody is there.** Someone who hasn't touched their window for three minutes, or has it hidden, is shown as away, and the chat says that they will see your message later. Another window of your own browser is a person too, marked as your other window. Write to it and your Claude answers from it. Claude never answers for a colleague. If an answer takes long or fails, the chat says so.

**A test user** is a made-up colleague for when you are alone. Press Add a test user, up to three times, and someone comes in through the meeting like a real person, with a Claude of their own, and goes from building to building. Write to them and they write back, played by your own Claude Code with only the tools that read files. Say hello and someone answers: the nearest test user, if no real person is there, or whoever you name. They only answer you, and Claude is only told what you wrote yourself. Claude also chooses where they go, once for each version of the code. Without Claude Code they only walk about. They go when you send them home or close the page.

- **What the others get:** your name, where you and your Claude are, your commit, the number of the pull request or merge you are in, whether you see the code as a city, a circuit board or a temple, whether your Claude is looking something up, and whether you are away from the window. What you write in the chat goes to the people in that room. They get your own face only if you let them.
- **What stays with you:** your code, what you ask Claude and what it answers. Each Claude is its owner's, with their own sign-in, and answers only them.
- **Who can join:** on your own computer, any window with the same city. From other computers, whoever has the invitation to your team's meeting.

A meeting is a small server of its own, `together.py`. It passes on only the things listed above and writes nothing down. Whoever runs it could read the chat. It has no way to reach `serve.py`, your files or your Claude Code, and `serve.py` still answers this computer alone.
`serve.py` holds a meeting that only this computer can reach. For a team, someone runs one where everybody can reach it:

    python3 together.py --host 0.0.0.0 --at http://<name of that computer>:8768      on an office network or VPN
    python3 together.py --at https://meet.example.com                                behind your own https address

It prints the invitation. Paste it once under Meet people on other computers, or open the link that Copy the invitation gives. From then on, opening the city puts you in that meeting. The invitation stays the same when the program is started again; `--new-key` replaces it, and then nobody can join with the old one.
Without https, anyone who can listen in on the network can read the key and join, so use the first only on a network you trust.

Everyone needs a city of the same name, built from the same project folder, which git doesn't share for you. The commits may differ. People are placed by the building they are nearest to, so they stand at the same one for everybody, and the list says who has another commit or is in a pull request.
Someone near a building that your city doesn't have is only listed. Buildings go by a scrambled number instead of their name; someone who already knows a file's path could work out that number.

What it can't do yet: talk, point, or go round a pull request or a plan as a group. Each person has their own runners, levers and doors. The panel isn't offered on phones.

## Your own face

Your face, in the Menu, puts your own face on your character. It works in any current browser, on a computer or a phone.

1. Choose a photo from the front and one from the side, or take them with the camera. The side is optional; without it, nose and chin keep an average depth.
2. Drag three or four named dots to your eyes, nose, ear and chin. The other dots are then put where they probably belong, and you move those that are off.
3. Pick hair, beard, glasses and colours, which don't come from the photos.

- **No AI model looks at the photos.** You mark them, and `likeness.js` works out how our own head has to bend and wraps the skin from the photos round it. Blinking and talking go on working.
- **The photos stay in the page** and are forgotten when the panel closes. The browser keeps the shape and a small picture of the skin, about 20 KB. Delete my face removes both.
- **Others see it only if you tick the box.** Then the meeting passes on that shape and picture, and forgets them when you leave. Whoever saw your face had it in their browser.
- **Use only photos of yourself.** A face made this way goes on its owner's own character, never on the people who explain the code.

The likeness depends on even light and on where you put the dots. Hair is ours, so it is the least like you. `mirror.js` is the panel.

## The same code as a circuit board

Press Circuit in the Menu, or on the start screen, and the same modules stand on a dark board with glowing copper. `?world=circuit` in the address opens it that way. Every part is where its building stands in the city, so you find your way in both.

- **A part** is a module, as large as its building's plot. A flat one is raised on a stack of boards, so that its top is as high as the building in the city and you can compare any two. Each district has a kind of part of its own. With fewer than eight districts, the kind also shows what a module is to the others: a start, shared by many, plain, or only data.
- **A gold pad** round a part is a function or class, and **a green ring** is a test file that imports the module. A warm floor means that the code changes often, and a dim outline that nothing else imports it.
- **A track** is an import. All the importers of one module share its track. Connections, or C, lights the ones that lead to and from a part, and pressing a module under Uses or Used by takes you there along its track.
- **Nobody there is a person.** Everyone is a small robot, you too: on one wheel, on tracks, on two legs or six, or hovering. Each job has its own build, and everyone else gets one made up from their name, in their borough's colour. What they say is the same as in the city.
- **Jobs that wait** ride round the capacitors on the backs of crawlers, one each. If the queue stops, so do they, and their track turns red.
- **You fly on a hoverboard**, in `board.js`, which steers like the carpet.
- **Walk into a part** and it lifts off, so you see the robots at its pads.
- **What works there:** everything that works in the city, with pull requests, plans, the timeline, What if, stories and levers. People who have the city open stand in the same places.

The tracks are laid in the page while you look on: under a second for a small codebase, a few seconds for 700 imports, and most of a minute for 3,000. They are laid again where a pull request or a moment in the timeline changes the imports.
`robot-plan.js` says which robot somebody is, `robot-body.js` builds it without a model file, and `robots.js` paints and moves it, answering to the same names as `people.js`. To add a kind, write a frame or a head in `robot-body.js` and name it in `robot-plan.js`.

`circuit-plan.js` says which part goes where, `tracks.js` lays the tracks, `copper.js` draws them and `circuit.js` builds the board, answering to the same names as `buildWorld` in `world.js`.

The parts come from the [Electronic Parts 3D Library](https://sin1.studio/electronic-parts-3d/en/) by sin1's studio (CC BY 4.0), and some in it from KiCad's library (CC BY-SA 4.0). `blender/circuit_parts.py` thins them out into `assets/parts.json`, and starts with its command.

## The same code as a temple

A codebase isn't tied to the city. Press Temple in the Menu, or on the start screen, and the same modules stand as a temple inspired by Angkor Wat. City brings you back. `?world=temple` in the address opens it that way.

- **How far in** a module stands is the longest chain of imports that leads to it. What nothing else imports is a gate, and what lies deepest is at the summit, so no import ever leads outwards. Modules that import each other in a circle lie equally deep.
- **A pillar** is a function or class. **A tree on the roof** means that no test imports the module. Test files are watch posts, and modules that no import joins to the rest stand in the park.
- **What works there:** walking, the people at the doors and pillars, connections, search, the code, Claude, the flying carpet, the map, other people and the chat, and day or dusk.
- **What doesn't yet:** pull requests, plans, the timeline, What if, stories and levers. Their buttons are hidden, and an address with a pull request, plan or moment in it opens the city.

You also meet people who have the other world open. Metres mean nothing between the two, so someone in the city or on the circuit board stands at the door of the same module in your temple, walks to the next one when they do, and hovers over its roof when they fly. The list says which world they are in.

The temple has room for only so much. A codebase that doesn't fit is told why, and its Temple button is off. A module can move to another gallery when imports change, because places aren't remembered there as they are in the city.
`temple-plan.js` decides where everything stands and `temple.js` builds it, answering to the same names as `buildWorld` in `world.js`.

## Moving through the history

Press Timeline in the Menu to go through the repository's history merge by merge. The bar at the bottom has a mark for each merge, as tall as the number of buildings it touched: green for built, amber for changed and red for taken down.
Drag along it, use Previous and Next (`,` and `.`), or press Play (P) and watch the city grow. Buildings rise when they are built, get larger or smaller with their code, stand in red for the merge that takes them down, and are then gone.

- **What a merge did** is in the panel on the left, with the changed lines a click away. The colours, frames and routes are those of a pull request.
- **People** at the doors tell what has happened to their building up to then: when it was built, which merges changed it, and how much it has grown. Pick one of those merges to go to it.
- **Walk through it** opens the city of that merge alone, as for a pull request, where you can go inside, ask everyone what it changes for them, and have Claude read it. Back to the timeline brings you back to the same merge.

`timeline.py` reads it from the repository on your computer, so GitHub isn't asked, and merges you haven't pulled aren't there. A commit made on the branch itself counts as a step too. The first time, it takes a second or two for each merge of a small repository, and about five for one with 1,200 Python files. After that only new merges are read. The page shows the latest 100.
For more or fewer:

    python3 timeline.py projects/code_worlds --most 20

The page goes back to the latest 100 when you press Timeline, so open the link that the command prints. The result is in `data/<project>/timeline/`, with the changed lines of every merge, so don't publish it.

What it can't see: today's buildings stand on today's plots in every step. One that was taken down gets a free plot in its district, or if there is none, a place in a borough called Taken down at the north end. Older versions are read with today's project folder. A file that was renamed is a building taken down and another one built. In the timeline the buildings are empty inside, and nothing there has a recorded voice.
Claude only has today's code there, and says so. The marks are evenly spaced, whatever time lay between two merges. A copy of the repository without its full history shows only the part it has.

## JavaScript

`"language": "javascript"` reads `.js`, `.mjs`, `.cjs` and `.jsx` files. Put it in a list with another language to have both in one city, each file as a building of its own.
Imports are followed through `import`, `export … from`, `require` and `import()`, as long as the path is written out and starts with a dot.
A file that only passes names on, like most `index.js` files, gets no building, and its names are followed to where they are defined.
Folders for tests, builds and other people's code are left out, and so is whatever git ignores, but a test next to the code, such as `pay.test.js`, is a building, and counts as a test of what it imports.

It uses [tree-sitter](https://tree-sitter.github.io), which builds a full syntax tree. `extract.py` and `compare.py` start themselves again through uv if it isn't installed. If uv can't use your Python, it brings its own.

What it can't see: TypeScript, imports through an alias such as `@/shop`, and calls on an object when the code doesn't make it clear which class it is.
When a class replaces a method of the class it extends, a call through `this` in the older class is still shown as going to the older method. A method replaced from outside the class isn't noticed either.

## Rust

`"language": "rust"` reads a crate or a whole workspace, found through its `Cargo.toml` files. Each crate gets its own
district. Set `root` to the workspace folder. The Rust parser is fetched through uv, as for JavaScript.

A file that only declares modules gets no building. Names passed on through it are followed to where they are defined.

## Another language

`read_python.py`, `read_rust.py` and `read_javascript.py` are the only parts that know a language, apart from the two recorders, which only know Python, and `compare.py`, which knows how Python is parsed. Write a `read(root, tests, package)` that returns the same dictionary, and a `SKIP` with the folders it leaves out.
Add it to `READERS` and `SUFFIXES` in `extract.py`, and to `PARSERS` there if it needs one, give it a name in `NAMES` in `compare.py`, and set `language` in `city.json`.
A reader can also have `meaning(text)`, `values(source)` and `unreadable(source)`, so that a pull request can tell a change of words from a change of code. `read_javascript.py` has all three. A module may also have a `name` for its sign.

## Private code

`data/` holds a full copy of each source file so the page can show it. It is ignored by git. Don't publish it.

Project folders describe the code too, so git ignores everything in `projects/` except the example.

## Tests

    node --test
    python3 -m unittest chat_test compare_test elder_test extract_test introduce_test places_test plan_test read_python_test record_paths_test record_test replay_test serve_test speak_test timeline_test together_test
    uv run --no-project --with tree-sitter --with tree-sitter-rust python -m unittest read_rust_test
    uv run --no-project --with tree-sitter --with tree-sitter-javascript python -m unittest compare_javascript_test read_javascript_test
