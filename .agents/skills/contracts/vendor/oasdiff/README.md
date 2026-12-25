# Pinned offline oasdiff

Source: [oasdiff v1.33.0](https://github.com/oasdiff/oasdiff/releases/tag/v1.33.0), Apache-2.0 (see LICENSE).
The unmodified official release archives cover macOS universal, Linux amd64 and Linux arm64.
`manifest.json` pins archive and extracted executable SHA256. Official release checksums were
verified when importing these files. These hashes detect later corruption; they are not an
independent attestation of the upstream build. The archives total approximately 26 MB and live outside this tree. CI takes the binary from the Harbor image pinned in `manifest.json` via `SDLC_OASDIFF_BIN`; `SDLC_OASDIFF_DIR` names a directory of the official archives.

`openapi_diff.py` verifies both hashes and the version, extracts only the regular `oasdiff`
member into a private temporary directory, and invokes it without shell interpolation.
Nothing is downloaded at runtime. Windows and other architectures fail explicitly.

The adapter captures only local repository `$ref` graphs in a temporary Git commit and passes
Git inputs with `--allow-external-refs=false`, an explicit empty config, and no OASDIFF_/GIT_
environment overrides. It never uses `--open`, URL inputs, fetch or ignore files. A per-process
90-second timeout and input limits (512 files, 20 MiB per file) bound execution. External files,
symlinks, duplicate keys, cyclic YAML aliases and unsupported dynamic/pathItems constructs fail.
The engine supports recursive schema refs; Kotlin parity supports JSON-pointer path/parameter refs.

Policy: validate both inputs, fail on WARN/ERR breaking checks, and include the full structured
diff. Preserve INFO/structural changes for review; a green result is not proof of all behavior
or arbitrary JSON Schema compatibility. See the upstream [3.1/3.2 limitations](https://github.com/oasdiff/oasdiff/blob/v1.33.0/docs/OPENAPI-31.md).
The gate supplements two reproduced cases in 1.33.0: required parameter identity collisions
across locations and loss of anonymous access. It does not maintain a second schema diff engine.

To upgrade:

1. Select a reviewed upstream tag and download all three assets plus its checksums and license.
2. Verify official archive checksums, inspect the executable members, calculate their SHA256,
   update manifest and replace the archives together; retain the license.
3. Run the real-engine Python regression suite and clean Linux CI. Review changed severities,
   negative/positive pairs, multi-file baseline behavior and both supplemental rules.
4. Publish a base release, then update consumers through the installer. Do not update only a
   consumer binary or float the engine version to latest.
