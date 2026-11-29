# Contributing

Worktree ships two Herdr mods and a layout. Edit `mods/worktree-sidebar/` for the space tree, tab bar, navigation or badges. Edit `mods/worktree-launcher/` for launching shells and agents. The layout in `layouts/` connects both mods to Herdr’s native terminal surface.

## Run the tests

Use Node.js 22.15+ and Python 3.9+. The JavaScript tests use Node’s built-in module hooks to exercise the mods against fixture machines. The Python tests cover the installer and the session probe.

```sh
node --test tests/*.test.mjs
python3 -m unittest discover -s tests
```

To inspect the install without touching an active configuration, use a temporary directory.

```sh
demo=$(mktemp -d)
python3 install.py --home "$demo"
```

## Test native keyboard dispatch on macOS

The native test checks focus, overlays and text inputs against Herdr’s vendored GPUI test platform. It uses a pinned public checkout of Herdr’s source and never opens a live terminal. From the root of this repository, use the Rust 1.96.1 toolchain and Node.js.

```sh
mkdir -p .upstream
git clone --no-checkout https://github.com/herdrdev/herdr-app.git .upstream/herdr-app
git -C .upstream/herdr-app checkout --detach 4eec49896b060f60114db94123c07bf97434688f
rustup toolchain install 1.96.1 --profile minimal
cargo +1.96.1 test --locked --manifest-path tests/native-keys/Cargo.toml
```

For a pull request, describe the user-visible change and which checks you ran. For UI changes, use fictional space names and terminal contents in screenshots. Update both README files when commands, shortcuts or installation behavior change.
