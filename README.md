# Code worlds

A walkable 3D city drawn from a codebase. One building is one module.

    python3 extract.py projects/code_worlds
    python3 -m http.server 8767 --bind 127.0.0.1

That builds the example, a small city drawn from this repository's own Python.

Open http://localhost:8767/ for the first city, or add `?city=<project>` for another.

Press N, or the Dusk button, for evening light with lit windows and wet streets. `&light=dusk` opens a city that way.
Help has a Faster setting for slower machines, which leaves out reflections, soft shading in corners and glow.
The page changes to it by itself if the first few seconds are slow. The light is all in `light.js`.

## Adding a codebase

Make a folder anywhere with a `city.json`, then run `extract.py` on it. Three lines are enough for a city with
districts, buildings, people at the doors, search and connections:

    {"title": "My service", "repo": "~/code/my-service", "root": "src/my_service"}

Everything else adds to that. `extract.py` stops and lists what is wrong if a line points at code that isn't there.

| In `city.json` | What it does |
|---|---|
| `repo`, `root`, `tests` | The repository (absolute, `~` or relative to the project folder), and the package and tests inside it |
| `package` | The name the code imports itself by. Defaults to the root folder's name. `""` if it imports from the root directly |
| `language` | `python` (the default) or `rust` |
| `labels`, `split`, `roofs` | District names, how to divide a big package by `words` in file names or by `folders`, roof colours |
| `bands` | Districts and squares from south to north. Worked out from size if left out |
| `landmarks` | The services: `id`, `kind`, `of`, and optionally `keeper`, `talk`, `at`, `in`, `title`, `map`, `records`, `service` with `file` |
| `ships` | Up to four services outside the system |
| `people` | Characters who stand at a module |
| `traffic` | What the simulation needs to know: who plays which role, what each step needs, what happens when it's missing |
| `guards` | Text that must stay absent from the code, or from one file (`in`), for what is written here to be true |

Kinds of landmark: `entrance`, `login`, `api`, `queue`, `scheduler`, `database`, `service`. Their models and usual places are
in `kinds.json`. Two of the same kind need different `at` values, measured from the middle of their square.

`levers.json` (optional) says what stops working when each service is stopped. `place` is a landmark, a module or `ship:<name>`.

`stories.json` (optional) is a list of guided routes. Each has a `button`, a `guide` and `stops`. A stop's `at` is `@<landmark>` or a module.

References to code are `file::function`, `file::Type::method` or `file#some text`.

In `traffic`, `roles` can name `front`, `login`, `store`, `queue`, `workers` and `clock`. Leave out what the system doesn't have.
Set `queueInMemory` when the queue is part of the program and is lost with it. An empty name in `tables` leaves that table out.
`where` notes the source of each number in `rules`. The page doesn't read it.

## Rust

`"language": "rust"` reads a crate or a whole workspace, found through its `Cargo.toml` files. Each crate gets its own
district. Set `root` to the workspace folder. The Rust parser is not part of Python, so run it like this:

    uv run --no-project --with tree-sitter --with tree-sitter-rust python extract.py projects/<project>

A file that only declares modules gets no building. Names passed on through it are followed to where they are defined.

## Another language

`read_python.py` and `read_rust.py` are the only parts that know a language. Write a `read(root, tests, package)` that returns the same dictionary,
add it to `READERS` in `extract.py`, and set `language` in `city.json`. A module may also have a `name` for its sign.

## Private code

`data/` holds a full copy of each source file so the page can show it. It is ignored by git. Don't publish it.

Project folders describe the code too, so git ignores everything in `projects/` except the example.

## Tests

    node --test sim.test.mjs
