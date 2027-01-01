# Code Worlds: the vision

Code Worlds turns a codebase into a city you can walk around, so that you can understand a system by exploring it and asking the people in it.
What is built today explains how the code is put together. The next big thing is showing how it behaves: give the code a different input, and watch its story take a different path.
After that, the city should show change: what a new requirement or a pull request would alter, and what each merge has altered so far. Three parts of that are here: walking through a pull request, moving through the history merge by merge, and planning a change with Claude and walking round it before it exists.
Several developers can also be in the same city at once, each with their own Claude. They see each other, find each other and chat; planning and reviewing there together come next.
And every world should have elders, who remember how the codebase came to be and can tell its story.

Status checked on 29 December 2026 against `main` at `0e5e72d`, with finding people, the chat and the temple added. How to use what exists is in the [README](README.md).

## What holds it together

These rules are drawn from how the project already works. A new idea should fit them, or be a reason to change them.

- **The city comes from the code.** One module is one building. Imports, calls, size, tests and recent changes are read from the repository.
- **Claims are checked.** Text written by a person can cite a line of code. If that code goes, the build stops and says so.
- **You are in it, on foot.** You learn by walking, talking and following someone, and the code itself is always one step away.
- **It only reads.** Nothing in the city changes the code it shows. Having Claude build a planned change would be the first exception, and it is only a maybe.
- **It stays on your machine.** Python scripts and a web page, with no database or hosted service. Code leaves only when you ask Claude, through your own Claude Code. Pull requests are read from GitHub, with your own access. If you share a city, your name and whereabouts go to the others through a meeting that one of you runs, and your code doesn't.

## At a glance

| Part | Status |
|---|---|
| A city from a Python, Rust or JavaScript codebase, or a mix | Done |
| People who explain their jobs, aloud if you record voices | Done |
| Claude beside you, answering from the code, as Clawd if you have the model | Done |
| Guided stories, and levers that stop a service | Done, but written by hand for each city |
| Replay of a real run | Done for Python, one run at a time |
| Buildings that stay put between builds | Done |
| Opening help: first steps to do in the city | Done |
| A fast ride: a flying carpet, with Claude on jets beside you | Done |
| Choose a pull request and walk through what it changes | Done for Python, Rust and JavaScript code |
| A timeline of the city, merge by merge | Done, for the latest 100 merges |
| **Different inputs, different code paths** | **In progress: follow an input from function to function, for recorded inputs** |
| Labels for what is read, simulated or recorded | Partly |
| An example city that shows all of this | Partly |
| Plan a change with Claude and walk round it before it exists | Done, in a first version |
| Have Claude write a specification from the plan | Done, in a first version |
| Have Claude build the planned change | Maybe |
| Several developers, each with their own Claude, in one city | Started: they see and find each other and chat, and test users can join in |
| The same codebase in different worlds | The city and a circuit board, for any codebase and with every tool; a temple you can walk, for codebases that fit, with fewer tools |
| World elders, who remember and tell the story of the codebase | Done, in a first version |
| A view of running systems, and Claude's notes between visits | Not decided |

## Done

**The city.** `extract.py` reads a Python package, a folder of JavaScript, or a Rust crate or workspace, and draws its modules, functions, imports and calls. Districts are grouped into boroughs. You can walk, search, use the map, open any function's code, and switch between day and dusk.

**Buildings that stay put.** Plots are remembered in `places.json`, so a longer file no longer rearranges the city. A new row can still push what is north of it, in one piece.

**People.** Everyone can say what they are responsible for, how it works, whom they work with and what breaks without them. The answers are put together from the code. KittenTTS can record voices for the main lines.

**Claude.** Claude walks beside you and takes typed questions about the person, building or district in front of you, using your own Claude Code with only the tools that read files. Claude appears as Clawd where the model file is in your copy, and has a lantern for a head everywhere else. The model is not part of this repository.

**Stories and levers.** A guide can lead you through a route. A lever stops a service, and a simulation shows what happens to the work. Both need someone to describe them in the project folder first.

**Replay.** One real run of a Python program can be recorded and played back at your own pace, with the calls it made and how its records changed. The story is checked against the recording.

**Opening help.** A newcomer gets a short list of things to do in the city, which tick themselves off. Nothing opens by itself after the first visit. Help starts from what you want to know.

**A fast ride.** A flying carpet crosses the city at up to three times running speed and keeps itself above the roofs. It can be steered or sent to a place, and it lands at the door of the building below. Claude flies beside you and can be asked things in the air.

**Walk through a pull request.** You choose a pull request, and the city shows what it touches. New, changed and removed buildings stand out, and so do new, changed and removed routes, each with a look of its own. Anyone affected can say how it changes what they do, including people whose own code stays the same but who rely on something that doesn't. Claude has a summary, and can read the change to say what it is for. You can be led round it or find your own way. Writing, approving and merging stay where they are today.

**A timeline of the city.** You move through the history of the repository merge by merge, or play it, and see what each one built, altered or took down. A merge says what it was for and shows its code, and any of them can be walked through like a pull request. The people at the doors tell what has happened to their building so far. It is read from git on your machine.

## In progress

- **Other worlds.** The same modules can stand as a circuit board instead of a city, with everything in the same place, imports as glowing tracks, and every tool of the city. They can also stand as a temple inspired by Angkor Wat, where you can walk, fly, use the map, ask people and Claude, read the code, and meet and chat with others, whichever world they are in. Still to come in the temple are pull requests, plans, the timeline and What if, room for larger codebases, and modules that keep their place.
- **Code paths**, described next. The What if button shows the logic of a function as paths through a field, and the way an input goes through it, gate by gate and on into the functions it calls.

## The next big thing: inputs that change the story

**The aim:** pick an input, and see which way the code goes. Every `if`, early return and caught error is a fork in the road. A different input takes a different fork, so the journey visits different people and ends somewhere else.

What a visitor should be able to do:

1. Choose between inputs, such as a valid order and one with no address.
2. Follow each one, and see at every fork what was tested and which way it went.
3. Put two journeys side by side and see where they part.
4. See the paths that none of the inputs took.
5. Read the logic from the layout: each `if`, `elif` and `else` as a fork, with what every branch leads to, and forks inside forks.

**What we can build on:** the replay already plays one recorded run, and guides already lead you along a route.

**What works now:** in the example city you can open any of the builder's functions that ran as a field with paths. An `if` splits the path into THEN and ELSE, loops go round, a decision inside another stands on that branch, and a `return` is a cottage where a path ends. You can play the path, stop, go back to the last gate or on to the next, and always see which file and line you are at. You change two inputs, and the bright path shows the way the program goes. All 32 combinations are real recorded runs. The paths that only other inputs took are bare earth, the ones nobody took are overgrown, and a decision can say which input goes the other way.

An input is followed from one function into the next, also into other files. Doorways stand where that happens, and a list shows the whole journey. Pick another input, and the city says in which function and at which gate the two first part, and takes you there. It works on a codebase of your own once you describe a few inputs for a part that is safe to run.

**Where the paths come from:** both the code and real runs. The code gives the paths, and the runs say which were taken. Nothing is simulated. An overgrown path only means that none of these runs took it, because a recording can't say whether some other input would.

**What is missing:** typing an input of your own, since each combination is recorded beforehand. The map shows one function at a time, never two journeys side by side. A choice made by looking something up in a table has no fork. Only Python programs can be recorded, and generators are drawn but not followed.

## Partly done

- **Showing what is real.** The levers panel says its traffic is invented, and a replay gives its date and commit. The traffic panel doesn't say it is simulated, and runners between buildings follow real imports but set off at random.
- **Showing what is unknown.** Files that can't be parsed are listed in the terminal, not in the city. Imports made by name while running are missed without a word.
- **The example city.** It is drawn from this repository's Python and JavaScript. It has no stories, levers or replay. Its test files stand as buildings, and every Python building is marked as untested.
- **Getting around without 3D.** There is search and a clickable map, but no full list of what is in the city. Only the close-up on a face heeds the reduced motion setting.

## After that: showing change

The foundation is there: `compare.py` compares any two commits, and the city shows the difference as building work. Walking through a pull request and the timeline both use it. `plan.py` lays a plan over the code in the same way.

**Plan a change with Claude.** The timeline shows what has happened to the city. A plan carries it on into what could happen next:

1. **Talk it through.** You describe what you need. Claude reads the code and says which buildings would change, which would be new or go, and which routes would be new, changed or removed.
2. **Walk round it.** The city shows the proposed change, and you go through it as you would a pull request. You can question it, change your mind and see it redrawn.
3. **Get a specification.** When you are happy with the plan, Claude writes it up as a specification for the change.
4. **Maybe, have Claude build it.** This is a possibility, not a promise.

A plan is a proposal, not a fact about the code, so the city keeps the two apart. Planned buildings are see-through, and everyone says what is so today and what is only planned. Which files to touch is Claude's judgement. Whether they are there, and who relies on them, is read from the code, and the city says where the plan and the code disagree.

**What is missing:** a plan has no place in the timeline yet, and you can't put two versions of a plan side by side. Plans and specifications are kept with the city on your own computer, not in the repository.

**Still to settle:** if Claude is to build a change, where that happens and who checks it.

## A city you share

**The aim:** several developers are in the same city at once, each with their own Claude. They see each other and look at the same code together.

**What works now:** whoever opens the same city on one computer is in it together at once, and a team joins its own meeting once and is then there every time. You see the others walk and fly through the city with their Claudes. Everyone still runs the city on their own computer. A list says who is there and takes you to them, and from the air everyone stands in a pillar of light. They chat with everyone, in private, or in rooms of their own. The meeting is a small server that passes on names, whereabouts and the chat, and nothing else. It works between different commits, because people are placed by the building they are near. To try it alone, you can add up to three test users, whom Claude plays and who write back. Your own other window answers through your Claude, and the chat says when someone is away or an answer fails.

What they might do there next:

- **Point at code** while they talk, so that a message can take you to the building it is about.
- **Plan a change together**, with their Claudes, and walk round the same proposal.
- **Review code together**, by going round a pull request as a group.

**Still to settle:** where a meeting runs when people aren't on one network, and whether one invitation for a whole team is enough to decide who may join. A shared plan or review means passing on more than whereabouts and chat, so what may leave someone's computer has to be decided then. It is also open whether the Claudes work together or each only answers its own developer, as now.

## The elders, who remember

**The aim:** every world has elders. An elder remembers, and can tell you the story of the codebase: how it began, what it grew into, what was tried and taken down, and how it came to be the way it is. You find an elder, sit down and listen, and come away knowing the place. A first version is done.

**How many there are** depends on the codebase. A small one may have a single elder who knows it all. A large one may have elders for different areas, each with the story of their own part.

**How an elder differs from what is here:** the timeline shows one merge at a time, the people at the doors know only their own building, and a guide follows a route that someone wrote. An elder ties it together into one story.

**What is done:**

- **An old elder on the porch of a rickety house by the entrance**, with a croaky voice, tells the story in chapters. On the circuit board it is a robot of around 1960 in a shed. They are in the city, on the circuit board and in the temple, but not in a pull request, a plan or the timeline.
- **The memory comes from git**, from the first commit on: what was written about each merge or commit, and when, with its pull request and the plans that were added in it. When nobody wrote down why, the elder says so.
- **The story is checked** against the commits it names. Dates, numbers and reasons have to be in them, and anyone can ask how the elder knows.
- **More than one elder** when a large area has a history mostly of its own. The first elder tells the rest.
- **Told again once a week**, if something has been added.

**Still to settle:**

- **What was said elsewhere**, in review comments, issues or chats, which an elder doesn't know yet.
- **Asking an elder something else.** For now Claude answers that, and Claude knows today's code better than its past.
- **Whether elders also remember what people tell them.** That is close to the open question below of whether Claude should remember a city.

## Also not started

In a suggested order:

1. **A better example city**, with a story, levers and a recorded run, so a newcomer sees the best parts first.
2. **Clear labels** on every connection and movement: read from the code, simulated or recorded. Proposed changes will need one too.

## Not decided

- **Explain code, or watch running systems?** The city could stay an explanation of code, or grow into a live view of a system at work. Code paths and everything listed above are useful either way. A live view would need a feed from the running system, and probably a server and storage.
- **Should Claude remember a city?** Claude could keep notes on each city between visits. Someone would have to decide what is kept, where, and who can read it.

## Left out for now

Approving or merging code from inside the city, because the city is for understanding it. Writing code there is left out too, unless Claude comes to build a planned change. Also live monitoring databases and performance forecasts, which only make sense if the city grows into a view of running systems.

## Keeping this true

When a change reaches `main`, update its line here in the same branch. Something is done when it is on `main`, not when it is written.
