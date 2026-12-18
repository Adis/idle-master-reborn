# Contributing

## How work is planned

Every milestone, and every larger change within one, is discussed and agreed before it is built. Open an issue with the proposal first, and open a pull request only once it is agreed.

## Development

```sh
bun install
bun run typecheck   # TypeScript, strict mode
bun run lint        # Biome lint and format check
bun run format      # Biome auto-fix
bun test
```

CI runs the same checks on every pull request, also on Windows, and builds and smoke-tests the binaries.

## Building

You need [Bun](https://bun.sh) (the version in `.bun-version`).

```sh
bun run dev -- --help      # run from source
bun run build              # build a single binary at dist/idle-master
```

`bun run build:linux-x64`, `bun run build:linux-arm64` and `bun run build:windows-x64` build for a specific system. Windows binaries cross-compile from Linux. `scripts/build.ts` drives the build, and `scripts/build-plugins.ts` patches a few dependencies that would otherwise read files from `node_modules` at runtime. Always test a binary from a folder outside the repo: one that still reads `node_modules` works inside the repo and crashes everywhere else.

## Releasing

1. Set the new version in `package.json`.
2. Add a `## [x.y.z] - YYYY-MM-DD` section to `CHANGELOG.md`. Its text becomes the release notes.
3. Merge that to `main`.
4. Tag it and push the tag:

   ```sh
   git tag v1.2.3
   git push origin v1.2.3
   ```

The Release workflow checks that the tag matches `package.json` and that the changelog has the section, runs the checks, builds and smoke-tests the three binaries, and publishes a GitHub release with the binaries, `SHA256SUMS` and the notes.

## Layout

| Folder                 | What lives there                   |
| ---------------------- | ---------------------------------- |
| `src/main.ts`          | Entry point                        |
| `src/cli.ts`           | Argument parsing and commands      |
| `src/config/`          | Settings file and data paths       |
| `src/steam/session/`   | Sign-in, tokens and web cookies    |
| `src/steam/community/` | Badge and game card page parsers   |
| `src/idle/`            | Idle engine and backends           |
| `src/ui/`              | Terminal interface                 |
| `src/stats/`           | Statistics file                    |
| `src/logging/`         | Log file                           |
| `scripts/`             | Build and release scripts          |
| `packaging/`           | systemd example                    |
| `test/fixtures/`       | Saved Steam pages for parser tests |

Keep the idle engine free of UI and network code, and give it an injected clock so long idle runs can be tested in milliseconds.
