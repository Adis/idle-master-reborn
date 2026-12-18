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

CI runs the same checks on every pull request and builds the Linux x64 and arm64 binaries.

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
| `test/fixtures/`       | Saved Steam pages for parser tests |

Keep the idle engine free of UI and network code, and give it an injected clock so long idle runs can be tested in milliseconds.
