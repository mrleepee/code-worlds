# Code Worlds: the vision

Code Worlds turns a codebase into a city you can walk around, so that you can understand a system by exploring it and asking the people in it.
What is built today explains how the code is put together. The next big thing is showing how it behaves: give the code a different input, and watch its story take a different path.
After that, the city should show change: what a new requirement would alter, and what each merge has altered so far.

Status checked on 28 December 2026 against `main` at `606303a`. How to use what exists is in the [README](README.md).

## What holds it together

These rules are drawn from how the project already works. A new idea should fit them, or be a reason to change them.

- **The city comes from the code.** One module is one building. Imports, calls, size, tests and recent changes are read from the repository.
- **Claims are checked.** Text written by a person can cite a line of code. If that code goes, the build stops and says so.
- **You are in it, on foot.** You learn by walking, talking and following someone, and the code itself is always one step away.
- **Looking never changes the code.** Today nothing in the city can. The one planned exception is a pull request, and only when you ask for it.
- **It stays on your machine.** Python scripts and a web page, with no database or hosted service. Code leaves only when you ask Claude, through your own Claude Code. Pull requests would also need your own GitHub access.

## At a glance

| Part | Status |
|---|---|
| A city from a Python or Rust codebase | Done |
| People who explain their jobs, aloud if you record voices | Done |
| Claude beside you, answering from the code, as Clawd if you have the model | Done |
| Guided stories, and levers that stop a service | Done, but written by hand for each city |
| Replay of a real run | Done for Python, one run at a time |
| Buildings that stay put between builds | Done |
| Opening help: first steps to do in the city | Done |
| A fast ride: a flying carpet, with Claude on jets beside you | Done |
| **Different inputs, different code paths** | **In progress: a first example works, but is too simple** |
| Labels for what is read, simulated or recorded | Partly |
| An example city that shows all of this | Partly |
| Discuss a new requirement with Claude and see what would change | Not started |
| A timeline of the city, merge by merge | Not started |
| Pull requests in the city | Not started |
| A JavaScript reader | Not started |
| A view of running systems, and Claude's notes between visits | Not decided |

## Done

**The city.** `extract.py` reads a Python package, or a Rust crate or workspace, and draws its modules, functions, imports and calls. Districts are grouped into boroughs. You can walk, search, use the map, open any function's code, and switch between day and dusk.

**Buildings that stay put.** Plots are remembered in `places.json`, so a longer file no longer rearranges the city. A new row can still push what is north of it, in one piece.

**People.** Everyone can say what they are responsible for, how it works, whom they work with and what breaks without them. The answers are put together from the code. Kokoro can record voices for the main lines.

**Claude.** Claude walks beside you and takes typed questions about the person, building or district in front of you, using your own Claude Code with only the tools that read files. Claude appears as Clawd where the model file is in your copy, and has a lantern for a head everywhere else. The model is not part of this repository.

**Stories and levers.** A guide can lead you through a route. A lever stops a service, and a simulation shows what happens to the work. Both need someone to describe them in the project folder first.

**Replay.** One real run of a Python program can be recorded and played back at your own pace, with the calls it made and how its records changed. The story is checked against the recording.

**Opening help.** A newcomer gets a short list of things to do in the city, which tick themselves off. Nothing opens by itself after the first visit. Help starts from what you want to know.

**A fast ride.** A flying carpet crosses the city at up to three times running speed and keeps itself above the roofs. It can be steered or sent to a place, and it lands at the door of the building below. Claude flies beside you and can be asked things in the air.

## In progress

- **Code paths**, described next. A first example can be tried in the example city with the What if button. It is being reworked to show the logic of the code.

## The next big thing: inputs that change the story

**The aim:** pick an input, and see which way the code goes. Every `if`, early return and caught error is a gate in the road. A different input opens a different gate, so the journey visits different people and ends somewhere else.

What a visitor should be able to do:

1. Choose between inputs, such as a valid order and one with no address.
2. Follow each one, and see at every gate what was tested and which way it went.
3. Put two journeys side by side and see where they part.
4. See the paths that none of the inputs took.
5. Read the logic from the layout: each `if`, `elif` and `else` as a fork, with what every branch leads to, and forks inside forks.

**What we can build on:** the replay already plays one recorded run, and guides already lead you along a route.

**What works now:** in the example city you can change three inputs of the city builder and watch its path change. All 16 combinations are real recorded runs. Gates show the decisions someone has described, the panel lists what changed, and a gate can say which input turns it.

**Where the paths come from:** both the code and real runs. The code gives the gates, and the runs say which way each one went. Nothing is simulated. A door that no run used is only shown as closed, because a recording can't say whether some other input would open it.

**What the first example gets wrong:** it is too simple, and its gates stand in a straight line. That shows an order of steps, not the logic. A row can't show that one decision only matters inside another, or where two branches lead. The next version needs the real shape of the branches, on code with enough logic to judge it by.

**What else is missing:** typing an input of your own, since each combination is recorded beforehand. A choice made by looking something up in a table has no gate. Only Python programs can be recorded. The gates' questions are written by hand. Only one path shows at a time, over the one before it.

## Partly done

- **Showing what is real.** The levers panel says its traffic is invented, and a replay gives its date and commit. The traffic panel doesn't say it is simulated, and runners between buildings follow real imports but set off at random.
- **Showing what is unknown.** Files that can't be parsed are listed in the terminal, not in the city. Imports made by name while running are missed without a word.
- **The example city.** It is drawn from this repository's Python, so it leaves out the JavaScript behind the page itself. It has no stories, levers or replay. Its test files stand as buildings, and every building is marked as untested.
- **Getting around without 3D.** There is search and a clickable map, but no full list of what is in the city. Only the close-up on a face heeds the reduced motion setting.

## After that: showing change

None of this is started. The three parts share one foundation: comparing two versions of the code and showing the difference in the city, with what was added, changed and removed as building work. Buildings already keep their place between builds, which makes such a comparison readable.

**Discuss a new requirement with Claude.** You describe what you need, talk it through with Claude, and Claude shows in the city what would change: new buildings, buildings to be altered, and new or cut connections. You can question the plan and see it redrawn. A plan is a proposal, not a fact about the code, so it must look different from what is really there. Today Claude answers in words and can't mark anything in the city.

**A timeline of the city.** You move through the history of the repository merge by merge, and see what each one built, altered or took down. Picking a merge says what it was for and shows its code. Today a city shows one version of the code, and smoke marks what changed in the last 90 days without saying what the change was.

**Pull requests in the city.** You work with a pull request where its changes stand: walk through them, discuss them with Claude, and open, review or merge it without leaving. A requirement you agreed with Claude could become a pull request, and once merged it is the newest step on the timeline.

**Still to settle:** what Claude may do by itself between agreeing a requirement and opening a pull request, and who has to approve a merge.

## Also not started

In a suggested order:

1. **A better example city**, with a story, levers and a recorded run, so a newcomer sees the best parts first.
2. **A JavaScript reader**, which would also let the example include its own page.
3. **Clear labels** on every connection and movement: read from the code, simulated or recorded. Proposed changes will need one too.

## Not decided

- **Explain code, or watch running systems?** The city could stay an explanation of code, or grow into a live view of a system at work. Code paths and everything listed above are useful either way. A live view would need a feed from the running system, and probably a server and storage.
- **Should Claude remember a city?** Claude could keep notes on each city between visits. Someone would have to decide what is kept, where, and who can read it.

## Left out for now

Live monitoring databases and performance forecasts. They only make sense if the city grows into a view of running systems.

## Keeping this true

When a change reaches `main`, update its line here in the same branch. Something is done when it is on `main`, not when it is written.
