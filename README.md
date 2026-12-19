# diskscope (`ds`)

**Find what's eating your disk space — fast, safe, and right inside your terminal.**

`diskscope` (short command: **`ds`**) is a lightweight, **strictly read-only** terminal disk usage analyzer for **Linux** and **macOS**. It shows *every* file and folder — including hidden dotfiles, symlinks, hard links, and unreadable folders — without ever modifying or deleting anything.

- **Two ways to explore** — drill down folder-by-folder (**List view**) or expand nested folders inline (**Tree view**)
- **Nothing hidden** — dotfiles (`.git`, `.cache`, `.env`), symlinks, and permission errors are always surfaced clearly
- **Safe against loops** — symlink cycles, diamond links, and bind mounts never hang or double-count
- **Accurate sizes** — deduplicates hard links and lets you flip between **Disk usage** and **Apparent size** in one keypress
- **Zero setup** — run as a single standalone binary (no Node.js needed), or via npm in just **42 KiB**
- **100% read-only** — inspect freely with zero risk of accidental deletion

---

## What It Looks Like

**List view** (default — drill into folders with `Enter` / `→`, go back with `←` / `Backspace`):

```text
 diskscope  /home/you/projects/app                 [LIST] [DISK] [DONE 1.4s]
────────────────────────────────────────────────────────────────────────────
  Size       Share           Items  Name
▸ 4.82 GiB   ████████████░░  48.3k  node_modules/
  2.14 GiB   █████░░░░░░░░░   1.2k  .cache/                     [hidden]
  1.65 GiB   ████░░░░░░░░░░  14.8k  dist/
  812.4 MiB  ██░░░░░░░░░░░░    342  .git/                       [hidden]
  124.0 MiB  ▌░░░░░░░░░░░░░      1  backup.tar.zst              [hardlink x2]
    0 B      ░░░░░░░░░░░░░░      0  latest -> ./dist/release    [symlink]
   12.0 KiB  ░░░░░░░░░░░░░░      0  private/                    [EACCES]
────────────────────────────────────────────────────────────────────────────
 node_modules  |  Disk: 4.82 GiB  Apparent: 4.19 GiB  Share: 53.8%
 ↑↓/jk Move  →/Enter Open  ←/h Up  t Tree  Space Expand  i Info  ? Help  q Quit
```

**Tree view** (press `t`, then expand/collapse any folder with `Space`):

```text
▾ 8.95 GiB   ██████████████  64.7k  app/
  ├── ▾ 4.82 GiB   ████████░░░░  48.3k  node_modules/
  │   ├── ▸ 1.12 GiB   ███░░░░░░░░░   8.4k  @next/
  │   └── ▸ 890.2 MiB  ██░░░░░░░░░░   6.1k  typescript/
  ├── ▸ 2.14 GiB   ████░░░░░░░░   1.2k  .cache/                 [hidden]
  └── ▸ 1.65 GiB   ███░░░░░░░░░  14.8k  dist/
```

---

## Quick Start

### Option 1: Standalone Binary (no Node.js required)

From the project folder:

```bash
# 1. Build the standalone binary for your OS/CPU
npm run build:sea

# 2. Install `diskscope` and the `ds` shortcut into ~/.local/bin (no sudo)
npm run install:local
```

Then run it from anywhere:

```bash
ds ~          # Analyze your home directory
ds .          # Analyze the current folder
```

> **If `ds: command not found`:** make sure `~/.local/bin` is on your `PATH`. Add this to `~/.bashrc` or `~/.zshrc` and restart your terminal:
> ```bash
> export PATH="$HOME/.local/bin:$PATH"
> ```

**Installer options:**

```bash
bash scripts/install.sh --system      # Install system-wide to /usr/local/bin
bash scripts/install.sh --no-alias    # Install only `diskscope` (skip `ds`)
bash scripts/install.sh --force       # Overwrite an existing unrelated `ds`
bash scripts/install.sh --uninstall   # Cleanly uninstall `diskscope` and its `ds` alias
```

### Option 2: Lightweight npm Install (42 KiB, requires Node.js >= 20.12)

If you already have Node.js installed and prefer a tiny install:

```bash
npm run bundle
npm link          # Adds both `diskscope` and `ds` globally
```

---

## Everyday Examples

```bash
ds                               # Scan the current folder
ds ~                             # Scan your home folder
ds -t ~/projects                 # Start directly in Tree view
ds -a /var/log                   # Show apparent file sizes (st_size)
ds --si ~/Downloads              # Use GB/MB instead of GiB/MiB
ds -x /                          # Also cross into other mounted drives
ds -L ./my-project               # Follow symlinked folders (loop-safe)
ds -d 2 .                        # Limit scan depth to 2 levels
ds --ascii --no-color .          # Plain ASCII output for older terminals
ds --json . > report.json        # Print JSON to stdout (or redirect to a file)
ds -o report.json .              # Export JSON directly to a file (implies --json)
ds --json --max-depth 1 . | jq   # Quick summary of top-level folder sizes
```

---

## Keyboard Shortcuts (Inside the TUI)

### Moving Around
| Key | Action |
| :--- | :--- |
| `↑` / `k`, `↓` / `j` | Move selection up or down |
| `PgUp` / `Ctrl+U`, `PgDn` / `Ctrl+D` | Jump up or down a page |
| `Home` / `g`, `End` / `G` | Jump to top or bottom |
| `→` / `l` / `Enter` | Open folder (for symlinks, jumps safely to the real target) |
| `←` / `h` / `Backspace` | Go back to parent folder (remembers where your cursor was!) |

### Views & Deep Analysis
| Key | Action |
| :--- | :--- |
| `t` | Switch between **List view** and **Tree view** |
| `Space` / `e` | Expand or collapse a folder in Tree view |
| `c` | Collapse all expanded folders |
| `i` | Open **Deep Inspector** (top file types, largest files, symlink details, permissions) |
| `s` | Cycle sort order (`size` → `name` → `items` → `mtime`) |
| `S` | Reverse sort order (ascending / descending) |
| `u` | Toggle **Disk usage** vs **Apparent size** |
| `b` | Toggle **IEC** (`GiB`/`MiB`) vs **SI** (`GB`/`MB`) units |

### Search & Utilities
| Key | Action |
| :--- | :--- |
| `/` | Filter items by name or symlink target (`Enter` keeps filter, `Esc` clears) |
| `a` | Toggle showing `[hidden]` badges *(hidden files are always counted)* |
| `r` | Rescan just the current folder (keeps hard-link totals accurate) |
| `Esc` | Cancel an in-progress scan, close an overlay, or clear the filter |
| `?` | Open the help overlay |
| `q` / `Ctrl+C` | Quit cleanly (restores your terminal screen and cursor) |

---

## CLI Options Reference

```text
diskscope [options] [path]
ds [options] [path]
```

| Flag | Default | Description |
| :--- | :--- | :--- |
| `-t`, `--tree` | List view | Start in expandable Tree view |
| `-a`, `--apparent` | Disk usage | Show apparent size (`st_size`) instead of allocated disk blocks |
| `--si` | IEC (`GiB`) | Use decimal SI units (`GB`/`MB`) instead of binary (`GiB`/`MiB`) |
| `-L`, `--follow-symlinks` | Off | Follow symlinked directories (with cycle and diamond guards) |
| `-x`, `--cross-fs` | Off | Cross mount points / other filesystems |
| `-c`, `--concurrency <n>` | `64` | Max concurrent filesystem operations (`1–512`) |
| `-d`, `--max-depth <n>` | Unlimited | Limit scan depth (also limits JSON tree depth) |
| `--ascii` | Off | Use ASCII connectors (`|--`, `` `-- ``) and bar characters (`#`, `-`) |
| `--no-color` | Auto | Disable ANSI colors *(also respects `NO_COLOR` and `TERM=dumb`)* |
| `--json` | Off | Print structured JSON instead of opening the interactive TUI |
| `-o`, `--output <file>` | — | Export JSON scan result directly to `<file>` (implies `--json`) |
| `-h`, `--help` | — | Show help |
| `-v`, `--version` | — | Show version |

---

## Understanding the Badges

| Badge | Meaning |
| :--- | :--- |
| `[hidden]` | Dotfile or hidden directory (e.g., `.git`, `.cache`, `.env`). Always included in totals. |
| `[symlink]` | Symbolic link shown with `-> target`. Never counted twice or expanded inline. |
| `[broken]` | Symlink whose target no longer exists or cannot be reached. |
| `[cycle]` | Symlink loop (e.g., `self -> .`, `a -> b -> a`) or bind-mount loop — safely stopped. |
| `[dup-ref]` | Directory already visited through another symlink (`-L` mode) — counted once. |
| `[hardlink xN]` | File sharing disk blocks with `N` directory entries (first copy counted). |
| `[hardlink xN dedup]` | Extra link to an already-counted hard-linked file (`0 B` added to disk total). |
| `[mount]` | Different filesystem / mounted drive (skipped unless you pass `-x` / `--cross-fs`). |
| `[EACCES]` / `[N err]` | Unreadable entry or folder containing `N` unreadable items. |
| `[special]` | Special file (socket, FIFO/named pipe, device node) — listed without opening it. |

---

## Disk Usage vs. Apparent Size

- **Disk usage** *(default)* is the real space allocated on your drive (`blocks × 512` bytes), with hard links counted only once. This matches what `du` reports.
- **Apparent size** (`-a` or press `u`) is the logical file size (`st_size`). A sparse disk image might look like `10 GiB` apparent while taking only `20 MiB` on disk.

---

## Built-In Safety Guarantees

- **Strictly read-only** — never deletes, moves, or modifies any file.
- **Loop-proof** — default scanning uses `lstat()` so symlinks are never descended into. Even with `-L`, ancestor `(dev, ino)` tracking catches cycles, a global seen-directory set stops diamond-symlink explosions, and real-directory tracking stops Linux bind-mount / macOS APFS firmlink loops.
- **Safe symlink navigation** — pressing `Enter` on a symlink resolves its canonical path via `realpath()` so breadcrumbs never spiral into `/a/self/self/self/...`.
- **64-bit inode precision** — uses `lstat(..., { bigint: true })` so large filesystems (XFS, Btrfs, ZFS, NFS) never collide hard-link or cycle IDs.
- **Safe filenames** — weird filenames containing raw ANSI escape codes or newlines are sanitized before printing so they can never mess up your terminal.
- **Deep-tree safe** — scanning, size rollup, tree rendering, and deep inspection are all iterative (no recursion), so very deep folder trees won't overflow the call stack.

---

## FAQ

**Why is the standalone SEA binary ~103 MiB?**  
Your actual `diskscope` code is only **42 KiB** — the rest is the embedded Node.js 22 runtime (V8, libuv, OpenSSL, ICU data). If you already have Node.js installed, `npm run bundle && npm link` gives you the exact same tool in **42 KiB**.

**Does it skip dotfiles or `node_modules`?**  
No. Everything is included by default. You can mute the `[hidden]` badge text visually with `a`, while keeping hidden items visible and counted.

**Can I use `ds` on folders I don't have permission to open?**  
Yes. Restricted folders are marked `[EACCES]` and skipped cleanly without crashing the scan.

**Can I cancel a slow scan on a huge drive?**  
Yes. Press `Esc` at any time to stop scanning and immediately browse everything collected so far.

---

## For Developers & Releases

```bash
npm run dev -- .     # Run directly from TypeScript source
npm run typecheck    # Strict TypeScript check (tsc --noEmit)
npm test             # Run unit & integration tests (node:test)
npm run bundle       # Build 42 KiB executable CJS bundle for npm
npm run build:sea    # Build stripped standalone Node 22 SEA binary
```

### Supported Release Targets (GitHub Actions)

Pushing a `v*` tag or manually triggering [release.yml](.github/workflows/release.yml) builds Node.js 22 LTS SEA binaries with SHA-256 checksums for:

| Target | Runner |
| :--- | :--- |
| `linux-x64` | `ubuntu-latest` |
| `linux-arm64` | `ubuntu-24.04-arm` |
| `darwin-arm64` | `macos-15` |
| `darwin-x64` | `macos-15-intel` |

### Project Layout

```text
src/
├── constants.ts     # Centralized defaults, limits & layout widths
├── cli.ts           # Zero-dep CLI argument parser
├── index.ts         # Entrypoint (TUI or --json)
├── util/            # Text sanitization, Unicode width, formatting & bars
├── model/           # Compact EntryNode, hardlink dedup & iterative rollup
├── scanner/         # Bounded-concurrency scanner, symlink & error helpers
├── analysis/        # Deep inspector (top types, largest files) & JSON output
└── tui/             # Zero-dep ANSI engine, diff renderer, List/Tree views
scripts/
├── build-sea.mjs    # Typecheck -> bundle -> strip -> postject -> smoke test
└── install.sh       # Local/system installer with safe `ds` alias & uninstall
tests/               # node:test suites for scanner, model, analysis & TUI
```

## License

ISC
